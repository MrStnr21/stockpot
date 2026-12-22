// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import * as v from 'valibot'

const positiveInteger = v.pipe(v.number(), v.safeInteger(), v.minValue(1))

const userIdentifier = v.pipe(positiveInteger, v.maxValue(2 ** 52))

const nonnegativeInteger = v.pipe(v.number(), v.safeInteger(), v.minValue(0))

const user = v.object({ id: userIdentifier, is_bot: v.boolean() })

const chatSchema = v.object({
	id: v.pipe(v.number(), v.safeInteger(), v.minValue(-(2 ** 52)), v.maxValue(2 ** 52)),
	type: v.picklist(['private', 'group', 'supergroup', 'channel']),
})

const entity = v.object({
	type: v.string(),
	offset: nonnegativeInteger,
	length: positiveInteger,
	url: v.optional(v.string()),
})

const sourceChat = v.object({ title: v.string() })

const sourceChannel = v.object({
	id: chatSchema.entries.id,
	title: v.string(),
	username: v.optional(v.string()),
})

const signature = v.optional(v.string())

const forwardOrigin = v.variant('type', [
	v.object({ type: v.literal('user') }),
	v.object({ type: v.literal('hidden_user') }),
	v.object({ type: v.literal('chat'), sender_chat: sourceChat }),
	v.object({
		type: v.literal('channel'),
		chat: sourceChannel,
		message_id: positiveInteger,
		author_signature: signature,
	}),
])

const knownOriginTypes = forwardOrigin.options.map(({ entries }) => entries.type.literal)

const newOriginType = v.pipe(v.string(), v.notValues(knownOriginTypes))

// The origin only labels a note. A type Telegram adds later is ignored, so its forward still saves.
const unknownOrigin = v.pipe(
	v.object({ type: newOriginType }),
	v.transform((): undefined => {
		// Read as a message without an origin.
	}),
)

export const messageSchema = v.object({
	message_id: positiveInteger,
	from: v.optional(user),
	chat: chatSchema,
	text: v.optional(v.string()),
	entities: v.optional(v.array(entity)),
	caption: v.optional(v.string()),
	caption_entities: v.optional(v.array(entity)),
	media_group_id: v.optional(v.string()),
	forward_origin: v.optional(v.union([forwardOrigin, unknownOrigin])),
	is_automatic_forward: v.optional(v.boolean()),
	via_bot: v.optional(v.unknown()),
})

export const callbackSchema = v.object({
	id: v.pipe(v.string(), v.nonEmpty()),
	from: user,
	message: v.optional(
		v.object({ message_id: positiveInteger, date: nonnegativeInteger, chat: chatSchema }),
	),
	data: v.optional(v.string()),
})

export const updateEnvelope = v.looseObject({
	update_id: v.pipe(positiveInteger, v.maxValue(Number.MAX_SAFE_INTEGER - 1)),
})

export type TelegramMessage = v.InferOutput<typeof messageSchema>

export type TelegramCallback = v.InferOutput<typeof callbackSchema>

export type TelegramEntity = v.InferOutput<typeof entity>

type TelegramChat = v.InferOutput<typeof chatSchema>

type DropReason = 'sender' | 'chat' | 'kind' | 'invalid'

interface Dropped {
	readonly kind: 'drop'
	readonly reason: DropReason
}

export type AuthorizedUpdate =
	| { readonly kind: 'message'; readonly message: TelegramMessage; readonly userId: number }
	| { readonly kind: 'callback'; readonly callback: TelegramCallback }

function isPrivateChat(chat: TelegramChat | undefined, userId: number): boolean {
	return chat?.type === 'private' && chat.id === userId
}

function authorizeMessage(
	message: TelegramMessage,
	allowedUsers: ReadonlySet<number>,
): AuthorizedUpdate | Dropped {
	const { from } = message

	if (message.is_automatic_forward === true) {
		return { kind: 'drop', reason: 'kind' }
	}

	if (
		!from ||
		from.is_bot ||
		'via_bot' in message ||
		(allowedUsers.size > 0 && !allowedUsers.has(from.id))
	) {
		return { kind: 'drop', reason: 'sender' }
	}

	return isPrivateChat(message.chat, from.id)
		? { kind: 'message', message, userId: from.id }
		: { kind: 'drop', reason: 'chat' }
}

export function authorizeUpdate(
	update: v.InferOutput<typeof updateEnvelope>,
	allowedUsers: ReadonlySet<number>,
): AuthorizedUpdate | Dropped {
	const kinds = Object.keys(update).filter((key) => key !== 'update_id')

	if (kinds.length !== 1) {
		return { kind: 'drop', reason: 'invalid' }
	}

	switch (kinds[0]) {
		case 'message': {
			const result = v.safeParse(messageSchema, update.message)

			return result.success
				? authorizeMessage(result.output, allowedUsers)
				: { kind: 'drop', reason: 'invalid' }
		}

		case 'callback_query': {
			const result = v.safeParse(callbackSchema, update.callback_query)

			if (!result.success) {
				return { kind: 'drop', reason: 'invalid' }
			}

			const callback = result.output

			if (callback.from.is_bot || !allowedUsers.has(callback.from.id)) {
				return { kind: 'drop', reason: 'sender' }
			}

			return isPrivateChat(callback.message?.chat, callback.from.id)
				? { kind: 'callback', callback }
				: { kind: 'drop', reason: 'chat' }
		}

		default: {
			return { kind: 'drop', reason: 'kind' }
		}
	}
}
