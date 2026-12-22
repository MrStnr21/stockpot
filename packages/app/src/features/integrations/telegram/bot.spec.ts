// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { describe, expect, it } from 'bun:test'

import {
	callbackFactory,
	fakeToken,
	messageFactory,
	ownerId,
	secondUserId,
	updateFactory,
} from './test-factories'
import { botHarness } from './test-helpers'

const droppedUpdateId = 12_345

function inbound(message: Parameters<typeof messageFactory.build>[0]) {
	return updateFactory.build({ update_id: droppedUpdateId, message: messageFactory.build(message) })
}

describe('Telegram bot', () => {
	describe('authorization', () => {
		it.each([
			['a stranger', inbound({ from: { id: secondUserId }, chat: { id: secondUserId } })],
			['a group', inbound({ chat: { type: 'group' } })],
			['a supergroup', inbound({ chat: { type: 'supergroup' } })],
			['a channel', inbound({ chat: { type: 'channel' } })],
			['a bot sender', inbound({ from: { is_bot: true } })],
			['a message via a bot', inbound({ via_bot: { id: secondUserId } })],
			['a malformed via_bot marker', inbound({ via_bot: null })],
			['a mismatched chat id', inbound({ chat: { id: secondUserId } })],
			['an automatic forward', inbound({ is_automatic_forward: true })],
			[
				'a missing sender',
				{
					update_id: droppedUpdateId,
					message: { message_id: 13, chat: { id: ownerId, type: 'private' } },
				},
			],
			['an edited message', { update_id: droppedUpdateId, edited_message: messageFactory.build() }],
			['a channel post', { update_id: droppedUpdateId, channel_post: messageFactory.build() }],
			['an unsupported update', { update_id: droppedUpdateId, inline_query: {} }],
			['an invalid message', { update_id: droppedUpdateId, message: { chat: false } }],
			['an ambiguous update', { ...inbound({}), edited_message: messageFactory.build() }],
			[
				'a stranger forwarding from the owner',
				{
					update_id: droppedUpdateId,
					message: {
						...messageFactory.build({ from: { id: secondUserId }, chat: { id: secondUserId } }),
						forward_origin: { type: 'user', sender_user: { id: ownerId } },
					},
				},
			],
			[
				'a stranger forwarding from an unknown origin type that names the owner',
				{
					update_id: droppedUpdateId,
					message: {
						...messageFactory.build({ from: { id: secondUserId }, chat: { id: secondUserId } }),
						forward_origin: { type: 'future_origin', sender_user: { id: ownerId } },
					},
				},
			],
			[
				'a channel forward without its channel',
				{
					update_id: droppedUpdateId,
					message: { ...messageFactory.build(), forward_origin: { type: 'channel' } },
				},
			],
			[
				'a stranger pressing a button',
				callbackFactory.build({
					update_id: droppedUpdateId,
					callback_query: { from: { id: secondUserId }, message: { chat: { id: secondUserId } } },
				}),
			],
			[
				'a bot pressing a button',
				callbackFactory.build({
					update_id: droppedUpdateId,
					callback_query: { from: { is_bot: true } },
				}),
			],
			[
				'a group callback',
				callbackFactory.build({
					update_id: droppedUpdateId,
					callback_query: { message: { chat: { type: 'group' } } },
				}),
			],
			[
				'a supergroup callback',
				callbackFactory.build({
					update_id: droppedUpdateId,
					callback_query: { message: { chat: { type: 'supergroup' } } },
				}),
			],
			[
				'a channel callback',
				callbackFactory.build({
					update_id: droppedUpdateId,
					callback_query: { message: { chat: { type: 'channel' } } },
				}),
			],
			[
				'a mismatched callback chat id',
				callbackFactory.build({
					update_id: droppedUpdateId,
					callback_query: { message: { chat: { id: secondUserId } } },
				}),
			],
			[
				'an inline callback lacking a private chat',
				{
					update_id: droppedUpdateId,
					callback_query: {
						id: 'inline-fixture',
						from: { id: ownerId, is_bot: false },
						data: 'c:5:7',
					},
				},
			],
		])('drops %s before calling any port or reply API', async (_label, update) => {
			const bot = botHarness([{ updates: [update] }])

			await bot.run()

			expect(bot.calls.slice(bot.calls.indexOf('delivered') + 1)).toEqual([
				'dropped',
				'now',
				'hasOwner',
				'getUpdates',
				'sleep',
			])
			expect(bot.offsets).toEqual([undefined, droppedUpdateId + 1])
			expect(bot.sends).toEqual([])
			expect(bot.answers).toEqual([])
			expect(bot.edits).toEqual([])
		})

		it('logs one count and reason for the whole batch without message or sender data', async () => {
			const dropped = inbound({
				from: { id: secondUserId },
				text: `note to ignore https://example.test/${fakeToken}`,
			})

			const bot = botHarness([
				{ updates: [dropped, { update_id: droppedUpdateId + 1, message: false }] },
			])

			await bot.run()

			const lines = bot.lines.filter((line) => line.includes('Telegram updates dropped'))

			expect(lines).toHaveLength(1)
			expect(JSON.parse(lines.join(''))).toMatchObject({ count: 2, reason: 'sender' })
			expect(lines.join('')).not.toMatch(
				/12345|note to ignore|example\.test|TEST-not-a-real-token/u,
			)
		})
	})

	describe('forwards', () => {
		it.each([
			['a known', { type: 'hidden_user' }, 'Forwarded from a person'],
			[
				'an unknown',
				{ type: 'future_origin', sender_user: { id: secondUserId }, chat: { title: 'Claimed' } },
				null,
			],
		])('saves an owner forward with %s origin type', async (_label, forward_origin, context) => {
			const message = messageFactory.build()

			const bot = botHarness([
				{ updates: [{ update_id: 5, message: { ...message, forward_origin } }] },
			])

			await bot.run()

			expect(bot.captures).toMatchObject([
				{ updateId: 5, userId: ownerId, note: { text: message.text, context, url: null } },
			])
			expect(bot.sends).toMatchObject([{ chat_id: ownerId, text: 'Saved.' }])
		})
	})

	describe('setup mode', () => {
		it('replies with the sender id without opening the store and limits replies per chat and across chats', async () => {
			const first = updateFactory.build({ update_id: 1 })

			const chats = Array.from({ length: 20 }, (_, index) => {
				const id = 1000 + index

				return updateFactory.build({
					update_id: index + 3,
					message: { from: { id }, chat: { id } },
				})
			})

			const bot = botHarness(
				[
					{ updates: [first, { ...first, update_id: 2 }, ...chats] },
					{ updates: [], advance: 60_000 },
					{ updates: [{ ...first, update_id: 23 }] },
				],
				{ allowedUsers: [] },
			)

			await bot.run()

			expect(bot.sends.map(({ chat_id }) => chat_id)).toEqual([
				ownerId,
				...chats.slice(0, 19).map(({ message }) => message.chat.id),
				ownerId,
			])
			expect(bot.sends[0]).toEqual({
				chat_id: ownerId,
				text: 'Your Telegram user id is 101. Add it to STOCKPOT_TELEGRAM_ALLOWED_USERS and restart stockpot.',
				reply_parameters: { message_id: first.message.message_id },
				link_preview_options: { is_disabled: true },
			})
			expect(bot.calls).not.toContain('enterGate')
			expect(bot.calls).not.toContain('lastUpdateId')
			expect(bot.calls).not.toContain('pruneUpdates')
			expect(bot.captures).toEqual([])
			expect(bot.choices).toEqual([])
			expect(
				bot.lines.filter((line) => line.includes('it only tells senders their own id')),
			).toHaveLength(1)
		})

		it('drops a non-private message and a callback in setup mode without touching the store or replying', async () => {
			const bot = botHarness(
				[{ updates: [inbound({ chat: { type: 'group' } }), callbackFactory.build()] }],
				{ allowedUsers: [] },
			)

			await bot.run()

			expect(bot.calls.slice(bot.calls.indexOf('delivered') + 1)).toEqual([
				'dropped',
				'now',
				'hasOwner',
				'getUpdates',
				'sleep',
			])
			expect(bot.sends).toEqual([])
			expect(bot.answers).toEqual([])
			expect(bot.edits).toEqual([])
		})
	})

	describe('media albums', () => {
		it.each([true, false])(
			'captures only the caption and sends at most one empty notice (caption first %s)',
			async (first) => {
				const caption = 'A media caption'

				const captioned = updateFactory.build({
					message: { text: undefined, caption, media_group_id: 'album' },
				})

				const uncaptioned = updateFactory.build({
					message: { text: undefined, media_group_id: 'album' },
				})

				const updates = first ? [captioned, uncaptioned] : [uncaptioned, captioned]

				const bot = botHarness([
					{
						updates: [...updates, uncaptioned].map((update, index) => ({
							update_id: index + 1,
							message: update.message,
						})),
					},
				])

				await bot.run()

				expect(bot.captures.map(({ note }) => note.text)).toEqual([caption])
				expect(bot.sends.map(({ text }) => text)).toEqual(
					first ? ['Saved.'] : ['Nothing saved: send text or a link.', 'Saved.'],
				)
			},
		)
	})
})
