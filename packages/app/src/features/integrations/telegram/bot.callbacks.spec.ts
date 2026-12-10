// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { describe, expect, it } from 'bun:test'

import { TelegramError } from './api'
import type { CategoryResult } from './ports'
import { callbackFactory, fakeToken, ownerId, secondUserId, updateFactory } from './test-factories'
import { botHarness } from './test-helpers'

const noteText = 'private fixture note text'

const noteUrl = 'https://example.test/never-reply'

const noteId = 123_456_789

const categoryName = '<Example & category>'

const fixtureCallback = 'callback-fixture'

describe('Telegram bot replies and callbacks', () => {
	it('replies to a captured message in plain text with up to eight categories and the history match first', async () => {
		const captured = updateFactory.build({
			update_id: 8888,
			message: {
				message_id: 17,
				text: noteText,
				entities: [{ type: 'text_link', offset: 0, length: 7, url: noteUrl }],
			},
		})

		const categories = Array.from({ length: 9 }, (_, index) => ({
			id: index + 1,
			name: `Category ${index + 1}`,
		}))

		const bot = botHarness([{ updates: [captured] }], {
			capture() {
				return { outcome: 'created', categories, preferred: 9, truncated: true }
			},
		})

		await bot.run()

		const buttons = [9, 1, 2, 3, 4, 5, 6, 7].map((id) => ({
			text: `Category ${id}`,
			callback_data: `c:8888:${id}`,
		}))

		expect(bot.sends).toEqual([
			{
				chat_id: ownerId,
				text: 'Saved; the end was cut. Pick a category:',
				link_preview_options: { is_disabled: true },
				reply_parameters: { message_id: 17 },
				reply_markup: {
					inline_keyboard: [
						buttons.slice(0, 2),
						buttons.slice(2, 4),
						buttons.slice(4, 6),
						buttons.slice(6),
					],
				},
			},
		])
		expect(bot.lines.join('')).not.toMatch(/8888|Category|never-reply|private fixture note text/u)
	})

	it('replies without buttons after a merge', async () => {
		const merged = updateFactory.build()
		const bot = botHarness([{ updates: [merged] }], { capture: () => ({ outcome: 'merged' }) })

		await bot.run()

		expect(bot.sends).toEqual([
			{
				chat_id: ownerId,
				text: 'Added to an existing note.',
				link_preview_options: { is_disabled: true },
				reply_parameters: { message_id: merged.message.message_id },
			},
		])
	})

	it.each([
		['malformed data', { data: 'no', result: null, text: 'This button no longer works.' }],
		['missing data', { data: undefined, result: null, text: 'This button no longer works.' }],
		[
			'trailing whitespace',
			{ data: 'c:5:7\n', result: null, text: 'This button no longer works.' },
		],
		[
			'overlong data',
			{ data: `c:${'1'.repeat(80)}:7`, result: null, text: 'This button no longer works.' },
		],
		[
			'unsafe numeric id',
			{ data: 'c:9007199254740993:7', result: null, text: 'This button no longer works.' },
		],
		[
			'an expired or absent row',
			{ data: 'c:5:7', result: { outcome: 'expired' }, text: 'This button has expired.' },
		],
		[
			'a deleted note',
			{ data: 'c:5:7', result: { outcome: 'note_deleted' }, text: 'This note was deleted.' },
		],
		[
			'a deleted category',
			{
				data: 'c:5:7',
				result: { outcome: 'category_deleted' },
				text: 'That category no longer exists.',
			},
		],
	] as const)(
		'answers an allowlisted callback with %s and leaves the keyboard alone',
		async (_label, { data, result, text }) => {
			const callback = callbackFactory.build({ callback_query: { id: fixtureCallback, data } })

			const bot = botHarness([{ updates: [callback] }], {
				chooseCategory: () => result ?? { outcome: 'expired' },
			})

			await bot.run()

			expect(bot.answers).toEqual([{ callback_query_id: fixtureCallback, text }])
			expect(bot.sends).toEqual([])
			expect(bot.edits).toEqual([])
			expect(bot.choices).toEqual(
				result === null ? [] : [{ updateId: 5, userId: ownerId, categoryId: 7 }],
			)
		},
	)

	it('passes the actual presser to the port so another allowed user cannot use the capture row', async () => {
		const callback = callbackFactory.build({
			callback_query: {
				id: fixtureCallback,
				from: { id: secondUserId },
				message: { chat: { id: secondUserId } },
			},
		})

		const bot = botHarness([{ updates: [callback] }], {
			allowedUsers: [ownerId, secondUserId],
			chooseCategory({ userId }): CategoryResult {
				return userId === ownerId
					? { outcome: 'saved', name: categoryName }
					: { outcome: 'expired' }
			},
		})

		await bot.run()

		expect(bot.choices).toEqual([{ updateId: 5, userId: secondUserId, categoryId: 7 }])
		expect(bot.answers).toEqual([
			{ callback_query_id: fixtureCallback, text: 'This button has expired.' },
		])
		expect(bot.edits).toEqual([])
	})

	it.each([1234, 0])(
		'answers a successful choice and removes keyboards only from accessible messages (date %s)',
		async (date) => {
			const callback = callbackFactory.build({
				callback_query: { id: fixtureCallback, message: { date } },
			})

			const bot = botHarness([{ updates: [callback] }], {
				chooseCategory: () => ({ outcome: 'saved', name: categoryName }),
			})

			await bot.run()

			const text = 'Saved as <Example & category>.'
			expect(bot.answers).toEqual([{ callback_query_id: fixtureCallback, text }])
			expect(bot.edits).toEqual(
				date === 0
					? []
					: [
							{
								chat_id: ownerId,
								message_id: 17,
								text,
								link_preview_options: { is_disabled: true },
								reply_markup: { inline_keyboard: [] },
							},
						],
			)
			expect(bot.lines.join('')).not.toContain(categoryName)
		},
	)

	it('waits for the current answer during stop and skips the follow-up edit and poll', async () => {
		const began = Promise.withResolvers<AbortSignal>()

		const bot = botHarness([{ updates: [callbackFactory.build()] }], {
			chooseCategory: () => ({ outcome: 'saved', name: categoryName }),
			async onReply(signal) {
				began.resolve(signal)

				await new Promise<void>((resolve) => {
					signal.addEventListener(
						'abort',
						() => {
							resolve()
						},
						{ once: true },
					)
				})
			},
		})

		bot.start()
		const signal = await began.promise
		await bot.stop()

		expect(signal.aborted).toBe(true)
		expect(bot.answers).toHaveLength(1)
		expect(bot.edits).toEqual([])
		expect(bot.offsets).toEqual([undefined])
		expect(bot.lines.join('')).not.toContain('did not stop')
	})

	it('retries a 429 reply once, caps that wait at 30 seconds and never exposes error details', async () => {
		const update = updateFactory.build({ update_id: 55 })
		let attempts = 0

		const bot = botHarness([{ updates: [update] }], {
			async onReply() {
				attempts += 1

				if (attempts === 1) {
					throw new TelegramError('sendMessage', 'api', { status: 429, retryAfter: 900 })
				}

				throw new Error(`provider description ${fakeToken} ${noteText} ${noteUrl} ${noteId}`)
			},
		})

		await bot.run()

		expect(attempts).toBe(2)
		expect(bot.sleeps).toEqual([30_000, 5000])
		expect(bot.captures).toHaveLength(1)
		expect(bot.offsets).toEqual([undefined, 56])
		expect(bot.lines.join('')).toContain('Telegram reply failed')
		expect(bot.lines.join('')).not.toMatch(
			/provider description|TEST-not-a-real-token|private fixture note text|never-reply|123456789/u,
		)
	})
})
