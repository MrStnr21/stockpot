// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { describe, expect, it } from 'bun:test'

import { TelegramError } from './api'
import { fakeToken, updateFactory } from './test-factories'
import { botHarness } from './test-helpers'

const hour = 3_600_000

describe('Telegram bot polling', () => {
	it('starts with no offset on an empty store and handles each batch in update id order', async () => {
		const later = updateFactory.build({ update_id: 202 })
		const earlier = updateFactory.build({ update_id: 201 })
		const bot = botHarness([{ updates: [later, earlier] }])

		await bot.run()

		expect(bot.offsets).toEqual([undefined, 203])
		expect(bot.captures.map(({ updateId }) => updateId)).toEqual([201, 202])
		expect(bot.prunes).toEqual([-48 * hour])
	})

	it('starts at the persisted maximum plus one and prunes at most once per hour', async () => {
		const bot = botHarness([{ advance: hour - 1 }, { advance: 1 }, {}], { lastUpdateId: 21 })

		await bot.run()

		expect(bot.offsets).toEqual([22, 22, 22, 22])
		expect(bot.prunes).toEqual([-48 * hour, -47 * hour])
	})

	it('omits an expired offset so the next randomly assigned lower id can arrive', async () => {
		const earlier = updateFactory.build({ update_id: 19_500 })
		const later = updateFactory.build({ update_id: 42 })
		const bot = botHarness([{ updates: [earlier] }, { advance: 48 * hour }, { updates: [later] }])

		await bot.run()

		expect(bot.offsets).toEqual([undefined, 19_501, undefined, 43])
		expect(bot.captures.map(({ updateId }) => updateId)).toEqual([19_500, 42])
	})

	it('replies to a duplicate without saving it again or sending a keyboard', async () => {
		const update = updateFactory.build({ update_id: 50 })
		const stored = new Set<number>()

		const bot = botHarness([{ updates: [update] }, { updates: [update] }], {
			capture({ updateId }) {
				if (stored.has(updateId)) {
					return { outcome: 'duplicate' }
				}

				stored.add(updateId)

				return { outcome: 'created', categories: [], preferred: null }
			},
		})

		await bot.run()

		expect(bot.captures.map(({ updateId }) => updateId)).toEqual([50, 50])
		expect([...stored]).toEqual([50])
		expect(bot.sends.map(({ text }) => text)).toEqual(['Saved.', 'Already saved.'])
		expect(bot.sends[1]).toEqual({
			chat_id: update.message.chat.id,
			reply_parameters: { message_id: update.message.message_id },
			link_preview_options: { is_disabled: true },
			text: 'Already saved.',
		})
		expect(bot.offsets).toEqual([undefined, 51, 51])
	})

	it('leaves a refused capture unconfirmed while the erase gate is closed', async () => {
		const prior = updateFactory.build({ update_id: 80 })
		const pending = updateFactory.build({ update_id: 81 })
		const releases: number[] = []
		let gateEntries = 0

		const bot = botHarness([{ updates: [prior, pending] }, { updates: [pending] }], {
			enterGate() {
				gateEntries += 1

				return gateEntries === 3
					? null
					: () => {
							releases.push(gateEntries)
						}
			},
		})

		await bot.run()

		expect(bot.offsets).toEqual([undefined, 81, 82])
		expect(releases).toEqual([1, 2, 4])
		expect(bot.sleeps).toEqual([5000, 5000])
		expect(bot.captures.map(({ updateId }) => updateId)).toEqual([80, 81])
		expect(bot.calls.slice(bot.calls.indexOf('sleep') - 1, bot.calls.indexOf('sleep') + 1)).toEqual(
			['enterGate', 'sleep'],
		)
	})

	it('waits one minute without polling or accessing Telegram storage before an owner exists', async () => {
		const bot = botHarness([], { hasOwner: false, holdWait: true })

		bot.start()

		try {
			expect(await bot.waiting).toBe(60_000)
			expect(bot.calls).toEqual(['now', 'hasOwner', 'sleep'])
			expect(bot.offsets).toEqual([])
		} finally {
			await bot.stop()
		}
	})

	it('rechecks owner presence under the gate after a long poll', async () => {
		const update = updateFactory.build({ update_id: 80 })
		const bot = botHarness([{ updates: [update], clearOwner: true }], { holdWait: true })

		bot.start()

		try {
			expect(await bot.waiting).toBe(60_000)
			expect(bot.calls.slice(bot.calls.indexOf('delivered') + 1)).toEqual([
				'now',
				'enterGate',
				'hasOwner',
				'releaseGate',
				'sleep',
			])
			expect(bot.captures).toEqual([])
			expect(bot.sends).toEqual([])
		} finally {
			await bot.stop()
		}
	})

	it('pauses at the 31st capture without counting duplicates or confirming the rest', async () => {
		const updates = Array.from({ length: 33 }, (_, index) =>
			updateFactory.build({ update_id: index + 1 }),
		)

		const bot = botHarness(
			[
				{ updates: updates.slice(0, 20) },
				{ updates: updates.slice(20) },
				{ updates: updates.slice(31) },
			],
			{
				capture: ({ updateId }) =>
					updateId === 21
						? { outcome: 'duplicate' }
						: { outcome: 'created', categories: [], preferred: null },
			},
		)

		await bot.run()

		expect(bot.offsets).toEqual([undefined, 21, 32, 34])
		expect(bot.sleeps).toEqual([60_000, 5000])
		expect(bot.captures.map(({ updateId }) => updateId)).toEqual(
			updates.map(({ update_id }) => update_id),
		)
	})

	it.each([
		[7, 7000],
		[0, 1000],
		[7200, hour],
		[undefined, 30_000],
	] as const)(
		'polls again at the same offset after a 429 with retry_after %s',
		async (retryAfter, wait) => {
			const error = new TelegramError('getUpdates', 'api', { status: 429, retryAfter })
			const bot = botHarness([{ error }], { lastUpdateId: 5 })

			await bot.run()

			expect(bot.offsets).toEqual([6, 6])
			expect(bot.sleeps).toEqual([wait, 5000])
		},
	)

	it('waits one minute per 409 and logs conflicts at most once per hour', async () => {
		const error = new TelegramError('getUpdates', 'http', { status: 409 })
		const bot = botHarness([{ error }, { error }, { advance: hour }, { error }])

		await bot.run()

		expect(bot.sleeps).toEqual([60_000, 60_000, 60_000, 5000])
		expect(
			bot.lines.filter((line) => line.includes('Another client is reading this bot')),
		).toHaveLength(2)
	})

	it.each([401, 404])('stops polling after a %s refusal', async (status) => {
		const bot = botHarness([{ error: new TelegramError('getUpdates', 'http', { status }) }])

		await bot.run()

		expect(bot.offsets).toEqual([undefined])
		expect(bot.lines.filter((line) => line.includes('stopped until restart'))).toHaveLength(1)
		expect(bot.sleeps).toEqual([5000])
	})

	it('backs off progressively after retryable failures and resets after a success', async () => {
		const bot = botHarness([
			{ error: new TelegramError('getUpdates', 'network') },
			{ error: new TelegramError('getUpdates', 'timeout') },
			{ error: new TelegramError('getUpdates', 'invalid') },
			{ error: new TelegramError('getUpdates', 'too_large') },
			{},
			{ error: new TelegramError('getUpdates', 'http', { status: 503 }) },
		])

		await bot.run()

		expect(bot.sleeps).toEqual([1000, 2000, 4000, 8000, 1000, 5000])
	})

	it('keeps a failed capture unconfirmed and saves the batch in order after recovery', async () => {
		const failureMessage = 'database is locked'
		const failed = updateFactory.build({ update_id: 41, message: { text: fakeToken } })
		const next = updateFactory.build({ update_id: 42 })
		const batch = { updates: [next, failed] }
		const failedAttempts = 10
		const polls = Array.from({ length: failedAttempts + 1 }, () => batch)
		let failuresRemaining = failedAttempts
		const saved: number[] = []

		const bot = botHarness(polls, {
			lastUpdateId: 40,
			capture({ updateId }) {
				if (updateId === 41 && failuresRemaining > 0) {
					failuresRemaining -= 1
					throw new Error(failureMessage)
				}

				saved.push(updateId)

				return { outcome: 'created', categories: [], preferred: null }
			},
		})

		await bot.run()

		const retryOffsets = Array.from({ length: failedAttempts + 1 }, () => 41)
		expect(bot.offsets).toEqual([...retryOffsets, 43])
		expect(bot.captures.map(({ updateId }) => updateId)).toEqual([...retryOffsets, 42])
		expect(bot.sleeps).toEqual([
			1000, 2000, 4000, 8000, 16_000, 32_000, 60_000, 60_000, 60_000, 60_000, 5000,
		])
		expect(saved).toEqual([41, 42])
		expect(bot.calls.indexOf('sendMessage')).toBeGreaterThan(bot.calls.lastIndexOf('delivered'))
		expect(bot.sends.map(({ text }) => text)).toEqual(['Saved.', 'Saved.'])

		const logs = bot.lines.join('\n')
		const warning = /"message":"Telegram poll failed","code":"internal","name":"Error"\}$/gmu

		expect(logs.match(warning)).toHaveLength(failedAttempts)
		expect(logs).not.toContain(failureMessage)
		expect(logs).not.toContain(fakeToken)
		expect(logs).not.toContain('Telegram update skipped')
	})

	it('aborts a pending poll on stop, then makes no API calls after stop', async () => {
		const bot = botHarness([])

		bot.start()
		bot.start()
		await bot.idle
		await bot.stop()
		await bot.finished

		expect(bot.pollSignals.map(({ aborted }) => aborted)).toEqual([true])
		expect(
			bot.calls.filter((call) => call.startsWith('getUpdates') || call === 'sendMessage'),
		).toEqual(['getUpdates'])
		expect(bot.sleeps).toEqual([5000])
		expect(bot.lines.join('')).not.toContain('did not stop')
	})

	it('bounds stop at five seconds when an in-flight poll ignores abort', async () => {
		const bot = botHarness([], { ignorePollAbort: true, stopTimeout: true })

		bot.start()
		await bot.idle
		await bot.stop()

		expect(bot.pollSignals.map(({ aborted }) => aborted)).toEqual([true])
		expect(bot.lines.join('')).toContain('did not stop within five seconds')

		bot.releasePoll()
		await bot.finished
		expect(bot.offsets).toEqual([undefined])
		expect(bot.sends).toEqual([])
	})
})
