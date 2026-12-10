// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { describe, expect, it } from 'bun:test'

import { updateFactory } from './test-factories'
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

	it.each([
		{ phase: 'between polls', pendingIds: [], restoredUpdateId: null },
		{ phase: 'during a batch', pendingIds: [501, 502], restoredUpdateId: 499 },
	])(
		'keeps the offset when the owner is erased $phase',
		async ({ pendingIds, restoredUpdateId }) => {
			const updateIds = [500, ...pendingIds]

			const updates = updateIds.map((id) =>
				updateFactory.build({ update_id: id, message: { message_id: id } }),
			)

			let owner: 'original' | 'missing' | 'restored' = 'original'
			let lastUpdateId: number | null = null

			const bot = botHarness(
				[
					{ updates },
					{ getUpdates: (offset) => updates.filter(({ update_id }) => update_id >= (offset ?? 0)) },
				],
				{
					get hasOwner() {
						if (owner !== 'missing') {
							return true
						}

						owner = 'restored'
						lastUpdateId = restoredUpdateId

						return false
					},
					get lastUpdateId() {
						return lastUpdateId
					},
					capture({ updateId }) {
						lastUpdateId = updateId

						return { outcome: 'created', categories: [], preferred: null }
					},
					async onReply() {
						if (owner === 'original') {
							owner = 'missing'
							lastUpdateId = null
						}
					},
				},
			)

			await bot.run()

			expect(bot.offsets).toEqual([undefined, 501, 501 + pendingIds.length])
			expect(bot.sleeps).toEqual([60_000, 5000])
			expect(bot.prunes).toEqual([-48 * hour, 60_000 - 48 * hour])
			expect(bot.captures.map(({ updateId }) => updateId)).toEqual(updateIds)
			expect(bot.sends.map((reply) => [reply.reply_parameters.message_id, reply.text])).toEqual(
				updateIds.map((id) => [id, 'Saved.']),
			)
		},
	)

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
