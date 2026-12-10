// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import type { Logger } from '#/server/log'

import { TelegramError, type SendMessage, type TelegramClient } from './api'
import { retryDelay } from './backoff'
import { readMessage } from './message'
import { withOwnerGate, type TelegramPorts } from './ports'
import {
	captureReply,
	categoryReply,
	help,
	nothingSaved,
	readCategoryChoice,
	setupReply,
} from './replies'
import type { AuthorizedUpdate, TelegramCallback, TelegramMessage } from './schemas'

const minute = 60_000

const previewsDisabled = { is_disabled: true } as const

type UpdateResult =
	{ readonly handled: string } | { readonly wait: number; readonly noOwner?: true }

type ReplyMethod = Exclude<keyof TelegramClient, 'getUpdates'>

interface HandlerOptions {
	readonly client: TelegramClient
	readonly ports: TelegramPorts
	readonly logger: Logger
	readonly signal: AbortSignal
	readonly setup: boolean
}

type HandleUpdate = (updateId: number, update: AuthorizedUpdate) => Promise<UpdateResult>

function fixedWindow(limit: number) {
	let end = -Infinity
	let count = 0
	const chats = new Set<number>()

	return {
		wait(now: number) {
			if (now >= end) {
				end = now + minute
				count = 0
				chats.clear()
			}

			return count >= limit ? end - now : 0
		},
		hasChat: (id: number) => chats.has(id),
		use(id?: number) {
			count += 1

			if (id !== undefined) {
				chats.add(id)
			}
		},
	}
}

function createReplySender({ client, ports, logger, signal }: HandlerOptions) {
	function stopped() {
		return signal.aborted
	}

	async function reply(method: ReplyMethod, request: () => Promise<void>) {
		for (let attempt = 0; attempt < 2 && !stopped(); attempt += 1) {
			try {
				// oxlint-disable-next-line eslint/no-await-in-loop -- Retry only after the first reply fails.
				await request()

				return
			} catch (error) {
				if (stopped()) {
					return
				}

				const status = error instanceof TelegramError ? error.status : undefined

				if (attempt === 0 && status === 429 && error instanceof TelegramError) {
					// oxlint-disable-next-line eslint/no-await-in-loop -- Telegram supplies the retry delay.
					await ports.sleep(retryDelay(error, 30), signal)
					continue
				}

				logger.warn('Telegram reply failed', { method, status })

				return
			}
		}
	}

	async function send(
		message: TelegramMessage,
		content: Pick<SendMessage, 'text' | 'reply_markup'>,
	) {
		return reply('sendMessage', async () =>
			client.sendMessage(
				{
					chat_id: message.chat.id,
					reply_parameters: { message_id: message.message_id },
					link_preview_options: previewsDisabled,
					...content,
				},
				signal,
			),
		)
	}

	return { reply, send }
}

function rememberAlbum(albums: Set<string>, album: string) {
	if (albums.has(album)) {
		return
	}

	albums.add(album)
	const oldest = albums.values().next().value

	if (albums.size > 100 && oldest !== undefined) {
		albums.delete(oldest)
	}
}

export function createUpdateHandler(options: HandlerOptions): HandleUpdate {
	const { client, ports, signal, setup } = options
	const { reply, send } = createReplySender(options)
	const captures = fixedWindow(30)
	const setupReplies = fixedWindow(20)
	const albums = new Set<string>()

	async function handleMessage(
		updateId: number,
		userId: number,
		message: TelegramMessage,
	): Promise<UpdateResult> {
		if (setup) {
			if (setupReplies.wait(ports.now()) === 0 && !setupReplies.hasChat(userId)) {
				setupReplies.use(userId)
				await send(message, { text: setupReply(userId) })
			}

			return { handled: 'setup' }
		}

		const content = readMessage(message)

		const album =
			message.media_group_id === undefined ? null : `${message.chat.id}:${message.media_group_id}`

		if (content.kind !== 'note') {
			if (content.kind === 'help') {
				await send(message, { text: help })
			} else if (album === null || !albums.has(album)) {
				if (album !== null) {
					rememberAlbum(albums, album)
				}

				await send(message, { text: nothingSaved })
			}

			return { handled: content.kind }
		}

		const wait = captures.wait(ports.now())

		if (wait > 0) {
			return { wait }
		}

		const result = withOwnerGate(ports, () =>
			ports.capture({ updateId, userId, note: content.note }),
		)

		if (result === 'gate') {
			return { wait: 5000 }
		}

		if (result === 'owner') {
			return { wait: minute, noOwner: true }
		}

		if (album !== null) {
			rememberAlbum(albums, album)
		}

		if (result.outcome !== 'duplicate') {
			captures.use()
		}

		const answer = captureReply(updateId, result, content.note.truncated)

		if (answer) {
			await send(message, answer)
		}

		return { handled: result.outcome }
	}

	async function handleCallback(callback: TelegramCallback): Promise<UpdateResult> {
		const choice = readCategoryChoice(callback.data)

		const result = choice
			? withOwnerGate(ports, () => ports.chooseCategory({ ...choice, userId: callback.from.id }))
			: null

		if (result === 'gate') {
			return { wait: 5000 }
		}

		if (result === 'owner') {
			return { wait: minute, noOwner: true }
		}

		const text = categoryReply(result)
		await reply('answerCallbackQuery', async () =>
			client.answerCallbackQuery({ callback_query_id: callback.id, text }, signal),
		)

		const { message } = callback

		if (result?.outcome === 'saved' && message && message.date !== 0) {
			await reply('editMessageText', async () =>
				client.editMessageText(
					{
						chat_id: message.chat.id,
						message_id: message.message_id,
						text,
						link_preview_options: previewsDisabled,
						reply_markup: { inline_keyboard: [] },
					},
					signal,
				),
			)
		}

		return { handled: result?.outcome ?? 'malformed' }
	}

	return async (updateId: number, update: AuthorizedUpdate): Promise<UpdateResult> =>
		update.kind === 'message'
			? handleMessage(updateId, update.userId, update.message)
			: handleCallback(update.callback)
}
