// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { describe, expect, it } from 'bun:test'

import { readMessage } from './message'
import { messageFactory } from './test-factories'

const link = 'https://example.test/story'

describe('readMessage', () => {
	it('trims plain text and creates a public, uncategorized Telegram note', () => {
		expect(readMessage(messageFactory.build({ text: '  one sentence  ' }))).toEqual({
			kind: 'note',
			note: {
				text: 'one sentence',
				context: null,
				url: null,
				private: false,
				categoryId: null,
				source: 'telegram',
				truncated: false,
			},
		})
	})

	it('uses caption entities and reads URL offsets in UTF-16 units', () => {
		const visible = 'example.test/story'
		const caption = `🌱 ${visible} word`

		const message = messageFactory.build({
			text: undefined,
			caption,
			caption_entities: [
				{ type: 'url', offset: 3, length: visible.length },
				{
					type: 'text_link',
					offset: caption.indexOf('word'),
					length: 4,
					url: 'https://example.test/hidden',
				},
			],
		})

		expect(readMessage(message)).toMatchObject({
			kind: 'note',
			note: { text: caption, url: link, context: 'Links:\nhttps://example.test/hidden' },
		})
	})

	it('uses the first web link in the body even when the entity list is out of order', () => {
		expect(
			readMessage(
				messageFactory.build({
					text: `🌱 word ${link}`,
					entities: [
						{ type: 'url', offset: 8, length: link.length },
						{ type: 'text_link', offset: 3, length: 4, url: 'https://example.test/hidden' },
					],
				}),
			),
		).toMatchObject({ note: { url: 'https://example.test/hidden', context: null } })
	})

	it.each([
		'ftp://example.test/story',
		'https://name:password@example.test/story',
		'https://@example.test/story',
		'mailto:info@example.test',
		'tel:1234',
	])('refuses an unsafe link (%s)', (url) => {
		expect(
			readMessage(
				messageFactory.build({
					text: url,
					entities: [{ type: 'url', offset: 0, length: url.length }],
				}),
			),
		).toMatchObject({ note: { url: null, context: null } })
		expect(
			readMessage(
				messageFactory.build({
					text: 'link',
					entities: [{ type: 'text_link', offset: 0, length: 4, url }],
				}),
			),
		).toMatchObject({ note: { url: null, context: null } })
	})

	it('refuses an overlong link while preserving the rest of the body', () => {
		const url = `https://example.test/${'x'.repeat(2048)}`

		const message = messageFactory.build({
			text: url,
			entities: [{ type: 'url', offset: 0, length: url.length }],
		})

		expect(readMessage(message)).toMatchObject({ note: { url: null, truncated: false } })
	})

	it.each([
		[
			'public',
			{
				chat: { id: -1_002_009_876_543, title: 'Example channel', username: 'example_channel' },
				url: 'https://t.me/example_channel/19',
				label: 'Example channel (@example_channel)',
			},
		],
		[
			'private',
			{
				chat: { id: -1_002_009_876_543, title: 'Example channel' },
				url: 'https://t.me/c/2009876543/19',
				label: 'Example channel',
			},
		],
	] as const)(
		'uses the %s channel post ahead of embedded links and keeps the author signature',
		(_kind, fixture) => {
			expect(
				readMessage(
					messageFactory.build({
						text: 'article',
						entities: [{ type: 'text_link', offset: 0, length: 7, url: link }],
						forward_origin: {
							type: 'channel',
							chat: fixture.chat,
							message_id: 19,
							author_signature: 'Columnist',
						},
					}),
				),
			).toMatchObject({
				note: {
					url: fixture.url,
					context: `Forwarded from ${fixture.label} · Columnist\n\nLinks:\n${link}`,
				},
			})
		},
	)

	it('labels a forwarded chat by its title', () => {
		expect(
			readMessage(
				messageFactory.build({
					forward_origin: { type: 'chat', sender_chat: { title: 'Example group' } },
				}),
			),
		).toMatchObject({ note: { url: null, context: 'Forwarded from Example group' } })
	})

	it.each([{ type: 'user' }, { type: 'hidden_user' }] as const)(
		'labels a $type forward as a person',
		(forward_origin) => {
			const message = messageFactory.build({ forward_origin })

			expect(readMessage(message)).toMatchObject({
				note: { url: null, context: 'Forwarded from a person' },
			})
		},
	)

	it('deduplicates hidden links, omits the primary URL and keeps at most ten', () => {
		const urls = Array.from({ length: 15 }, (_, index) => `https://example.test/${index}`)
		const linkedWords = [link, link, ...urls, ...urls]

		const message = messageFactory.build({
			text: 'word '.repeat(linkedWords.length),
			entities: linkedWords.map((url, index) => ({
				type: 'text_link',
				offset: index * 5,
				length: 4,
				url,
			})),
		})

		expect(readMessage(message)).toMatchObject({
			note: { url: link, context: `Links:\n${urls.slice(0, 10).join('\n')}` },
		})
	})

	it('splits a 4096-unit text and only marks truncation when context exceeds its limit', () => {
		const text = 'a'.repeat(1000)
		const extra = 'b'.repeat(3096)
		const message = messageFactory.build({ text: text + extra })

		expect(readMessage(message)).toMatchObject({ note: { text, context: extra, truncated: false } })

		const hidden = `https://example.test/${'x'.repeat(1400)}`

		const result = readMessage({
			...message,
			entities: [
				{ type: 'url', offset: 0, length: 15 },
				{ type: 'text_link', offset: 16, length: 8, url: hidden },
			],
		})

		expect(result).toMatchObject({ note: { text, truncated: true } })

		if (result.kind === 'note') {
			expect(result.note.context).toHaveLength(4000)
			expect(result.note.context).toStartWith(`${extra}\n\nLinks:\n`)
		}
	})

	it('keeps surrogate pairs on either side of the text boundary and repairs ill-formed text', () => {
		const text = 'a'.repeat(999)

		expect(readMessage(messageFactory.build({ text: `${text}🌱x\uD801` }))).toMatchObject({
			note: { text, context: '🌱x�', truncated: false },
		})
	})

	it('trims leading whitespace from the text that spills into context', () => {
		const text = 'a'.repeat(1000)
		const message = messageFactory.build({ text: `${text} \n\tremaining text` })

		expect(readMessage(message)).toMatchObject({
			note: { text, context: 'remaining text', truncated: false },
		})
	})

	it.each(['/start', '/help', '/unknown'])(
		'returns help for a leading %s command entity',
		(text) => {
			expect(
				readMessage(
					messageFactory.build({
						text,
						entities: [{ type: 'bot_command', offset: 0, length: text.length }],
					}),
				),
			).toEqual({ kind: 'help' })
		},
	)

	it('skips uncaptioned media', () => {
		expect(readMessage(messageFactory.build({ text: undefined }))).toEqual({ kind: 'empty' })
	})
})
