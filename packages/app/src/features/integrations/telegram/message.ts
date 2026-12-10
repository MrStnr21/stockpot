// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { cutText } from '#/lib/text'

import type { TelegramEntity, TelegramMessage } from './schemas'

export interface TelegramNote {
	readonly text: string
	readonly context: string | null
	readonly url: string | null
	readonly source: 'telegram'
	readonly private: false
	readonly categoryId: null
	readonly truncated: boolean
}

type MessageContent =
	{ readonly kind: 'note'; readonly note: TelegramNote } | { readonly kind: 'help' | 'empty' }

type Origin = NonNullable<TelegramMessage['forward_origin']>

const maxTextLength = 1000

const maxContextLength = 4000

const maxUrlLength = 2048

const maxHiddenLinks = 10

// oxlint-disable-next-line eslint/no-control-regex -- URL parsing silently strips some controls.
const invalidUrlCharacters = /[\s\\\u0000-\u001F\u007F]/u

const webAuthority = /^https?:\/\/(?<host>[^/?#]+)/iu

function webUrl(value: string): string | null {
	if (value.length > maxUrlLength || invalidUrlCharacters.test(value)) {
		return null
	}

	const authority = webAuthority.exec(value)?.groups?.host

	if (authority === undefined || authority.includes('@')) {
		return null
	}

	const parsed = URL.parse(value)

	if (!parsed || parsed.username || parsed.password) {
		return null
	}

	return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? value : null
}

function entityUrl(body: string, entity: TelegramEntity): string | null {
	const { offset, length, type } = entity

	if (offset + length > body.length) {
		return null
	}

	if (type === 'text_link') {
		return entity.url === undefined ? null : webUrl(entity.url)
	}

	if (type !== 'url') {
		return null
	}

	const visible = body.slice(offset, offset + length)

	// A bare domain can carry a port. URL parses the domain before the colon as a scheme.
	const hasScheme =
		/^[a-z][a-z\d+.-]*:/iu.test(visible) && !/^[^/:]+\.[^/:]+:\d+(?:[/?#]|$)/u.test(visible)

	return webUrl(hasScheme ? visible : `https://${visible}`)
}

function channelLink(origin: Origin | undefined): string | null {
	if (origin?.type !== 'channel') {
		return null
	}

	const { id, username } = origin.chat

	if (username !== undefined && /^[a-z\d_]+$/iu.test(username)) {
		return webUrl(`https://t.me/${username}/${origin.message_id}`)
	}

	const privateChannel = /^-100(?<identifier>0*[1-9]\d*)$/u.exec(String(id))?.groups?.identifier

	return privateChannel === undefined
		? null
		: `https://t.me/c/${privateChannel}/${origin.message_id}`
}

function originLabel(origin: Origin | undefined): string {
	if (!origin) {
		return ''
	}

	if (origin.type === 'channel') {
		const username = origin.chat.username === undefined ? '' : ` (@${origin.chat.username})`
		const signature = origin.author_signature === undefined ? '' : ` · ${origin.author_signature}`

		return `Forwarded from ${origin.chat.title}${username}${signature}`
	}

	return origin.type === 'chat'
		? `Forwarded from ${origin.sender_chat.title}`
		: 'Forwarded from a person'
}

function linksFrom(body: string, entities: readonly TelegramEntity[], channelUrl: string | null) {
	let url = channelUrl
	const hidden = new Set<string>()

	for (const entity of entities.toSorted((left, right) => left.offset - right.offset)) {
		const link = entityUrl(body, entity)

		if (link === null) {
			continue
		}

		url ??= link

		if (entity.type === 'text_link' && link !== url && hidden.size < maxHiddenLinks) {
			hidden.add(link)
		}
	}

	return { url, links: hidden.size > 0 ? `Links:\n${[...hidden].join('\n')}` : '' }
}

export function readMessage(message: TelegramMessage): MessageContent {
	const body = message.text ?? message.caption ?? ''
	const entities = (message.text === undefined ? message.caption_entities : message.entities) ?? []
	const content = body.trim().toWellFormed()

	if (entities.some(({ type, offset }) => type === 'bot_command' && offset === 0)) {
		return { kind: 'help' }
	}

	if (!content) {
		return { kind: 'empty' }
	}

	const { url, links } = linksFrom(body, entities, channelLink(message.forward_origin))
	const text = cutText(content, maxTextLength)

	const fullContext = [
		originLabel(message.forward_origin),
		content.slice(text.length).trim(),
		links,
	]
		.filter(Boolean)
		.join('\n\n')
		.toWellFormed()

	const context = cutText(fullContext, maxContextLength)

	return {
		kind: 'note',
		note: {
			text,
			context: context || null,
			url,
			source: 'telegram',
			private: false,
			categoryId: null,
			truncated: context.length < fullContext.length,
		},
	}
}
