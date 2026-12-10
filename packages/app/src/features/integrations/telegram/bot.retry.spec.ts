// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { describe, expect, it } from 'bun:test'

import { TelegramError } from './api'
import { fakeToken, updateFactory } from './test-factories'
import { botHarness } from './test-helpers'

const hour = 3_600_000

describe('Telegram bot polling retries', () => {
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
})
