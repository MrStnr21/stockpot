// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { describe, expect, it } from 'bun:test'
import {
	cardView,
	jobView,
	levelCard,
	levels,
	type CardViewChanges,
} from '#tests/factories/card-views'

import { formatIds } from '#/lib/format-ids'
import { cardEn } from '#/lib/i18n/card-en'
import { cardRu } from '#/lib/i18n/card-ru'

import { blockTexts, type Block } from '../shared/blocks'
import type { LevelCard } from '../shared/card-view'
import { cardMarkdown } from './card-markdown'
import { cardLayout, type Depth } from './card-panel'
import type { ScreenContext } from './card-screen'

const context: ScreenContext = {
	strings: cardEn,
	locale: 'en',
	timeZone: 'UTC',
	batchTime: '06:30',
}

const source = { title: 'Docs', url: 'https://example.com/docs' }

function markdownOf(view: ReturnType<typeof cardView>, picked: Depth = 1, screen = context) {
	return cardMarkdown(view, cardLayout(view, picked), screen)
}

/** The Markdown of a card titled Term with these blocks and, unless given, no sources. */
function answer(
	blocks: Block[] | null,
	card: Partial<LevelCard> = {},
	changes: CardViewChanges = {},
) {
	const written = levelCard('technology', 1, { blocks, sources: [], ...card })

	const view = cardView('technology', {
		levels: levels({ card: written }),
		...changes,
		note: { text: 'Term', status: 'ready', ...changes.note },
	})

	return markdownOf(view)
}

const anyBlocks: Block[] = [{ kind: 'note', heading: 'inShort', text: 'x' }]

/** One option, next to the page it was checked on. */
function comparedWith(page: string | null): Block[] {
	return [
		{
			kind: 'compare',
			heading: 'options',
			items: [{ name: 'A', pros: 'b', cons: 'c', source: page }],
		},
	]
}

function paragraphs(...given: string[]) {
	return answer([{ kind: 'text', heading: 'inShort', paragraphs: given }])
}

describe('cardMarkdown', () => {
	it('writes every kind of block under its heading, then the sources', () => {
		const markdown = answer(
			[
				{ kind: 'text', heading: 'inShort', paragraphs: ['One.', 'Two.'] },
				{ kind: 'note', heading: 'mistake', text: 'A slip.' },
				{ kind: 'code', heading: 'code', text: 'if (a) {\n\tb()\n}' },
				{ kind: 'list', heading: 'seenIn', items: ['Here', 'There'] },
				{ kind: 'steps', heading: 'steps', items: ['First', 'Second'] },
				{ kind: 'tags', heading: 'collocations', items: ['pure luck'] },
				{ kind: 'examples', heading: 'examples', items: [{ text: 'Hi.', translation: 'Привет.' }] },
				{ kind: 'pairs', heading: 'worksWith', items: [{ name: 'Bun', note: 'A runtime' }] },
				{
					kind: 'compare',
					heading: 'options',
					items: [
						{ name: 'A', pros: 'Fast', cons: 'Big', source: 'https://www.example.org/a/' },
						{ name: 'B', pros: 'Small', cons: 'Slow', source: null },
						{ name: 'C', pros: 'Old', cons: 'Older' },
					],
				},
				{ kind: 'exercises', heading: 'exercises', items: [{ prompt: 'Why?', answer: 'So.' }] },
			],
			{ sources: [source, { ...source, url: 'https://example.com/b', supports: 'The limit' }] },
		)

		expect(markdown).toBe(
			[
				'# Term',
				'## In short',
				'One.',
				'Two.',
				'## Typical mistake',
				'A slip.',
				'## In code',
				'```\nif (a) {\n\tb()\n}\n```',
				'## Where you will meet it',
				'- Here\n- There',
				'## Steps',
				'1. First\n2. Second',
				'## Goes with',
				'- pure luck',
				'## Examples',
				'- *Hi.*  \n  Привет.',
				'## Works with',
				'- **Bun**: A runtime',
				'## Current options',
				[
					'- **A** ([example.org](https://www.example.org/a/))',
					'  - Pros: Fast',
					'  - Cons: Big',
					'- **B** (Not checked)',
					'  - Pros: Small',
					'  - Cons: Slow',
					'- **C**',
					'  - Pros: Old',
					'  - Cons: Older',
				].join('\n'),
				'## Practice',
				'1. Why?  \n   Answer: So.',
				'## Sources',
				'- [Docs](https://example.com/docs)\n- [Docs](https://example.com/b)  \n  The limit',
			].join('\n\n'),
		)
	})

	it.each(formatIds)('holds all the text of a stored %s card', (format) => {
		const card = levelCard(format, 1)
		const markdown = markdownOf(cardView(format, { levels: levels({ card }) })) ?? ''
		const plain = markdown.replaceAll('\\', '').replaceAll(/\s+/gu, ' ')

		for (const text of blockTexts(card.blocks ?? [])) {
			expect(plain).toContain(text.replaceAll('\\', '').replaceAll(/\s+/gu, ' '))
		}
	})

	describe('privacy', () => {
		it('holds nothing about the note but its title', () => {
			const markdown = answer(
				[{ kind: 'text', heading: 'inShort', paragraphs: ['The answer.'] }],
				{
					engine: 'agent-command',
					model: 'SECRET model',
					isDraft: true,
					searchSuggestions: '<b>SECRET suggestions</b>',
				},
				{
					note: { id: 987_654, context: 'SECRET context', isPrivate: true, isKept: true },
					category: { id: 1, name: 'SECRET category', color: 'tech', icon: 'tech' },
					sense: 'SECRET sense',
				},
			)

			expect(markdown).toBe('# Term\n\n## In short\n\nThe answer.')
		})
	})

	describe('levels', () => {
		const first = { card: levelCard('technology', 1, { sources: [source] }) }

		it('adds the older levels of an answer, and each source once', () => {
			const second = { card: levelCard('technology', 2, { sources: [source] }) }

			const older = cardView('technology', {
				note: { text: 'Term', status: 'read' },
				levels: levels(first, second, { job: jobView() }),
			})

			const markdown = markdownOf(older)

			expect(markdown).toContain('\n\n## In more depth\n\n### ')
			expect(markdown?.split(source.url)).toHaveLength(2)
			expect(markdown).not.toContain('asked for earlier')
		})

		it('leaves out an older level that cannot be read', () => {
			const unreadable = { card: levelCard('technology', 2, { blocks: null }) }

			const markdown = markdownOf(
				cardView('technology', { note: { status: 'read' }, levels: levels(first, unreadable) }),
			)

			expect(markdown).toContain('## In short')
			expect(markdown).not.toContain('In more depth')
		})

		it('holds only the level of a word that is on screen', () => {
			const word = cardView('vocabulary', {
				note: { status: 'ready' },
				levels: levels({ card: levelCard('vocabulary', 1) }, { card: levelCard('vocabulary', 2) }),
			})

			expect(markdownOf(word, 1)).toContain('## Translation')
			expect(markdownOf(word, 2)).toContain('## Near synonyms')
			expect(markdownOf(word, 2)).not.toContain('## Translation')
			expect(markdownOf(word, 3)).toBeNull()
		})
	})

	it('is null for a card that waits or cannot be read', () => {
		expect([markdownOf(cardView('concept')), answer(null, { sources: [source] })]).toEqual([
			null,
			null,
		])
	})

	it('has the headings in the language of the interface', () => {
		const view = cardView('technology', { levels: levels({ card: levelCard('technology', 1) }) })

		expect(markdownOf(view, 1, { ...context, strings: cardRu })).toContain('## Источники')
	})

	it('says when nobody can vouch for the pages next to the options', () => {
		const engine = 'agent-command'

		expect(answer(comparedWith(source.url), { engine })).toContain('The agent named these pages.')
		expect(answer(comparedWith(source.url))).not.toContain('The agent named these pages.')
		expect(answer(comparedWith(null), { engine })).not.toContain('The agent named these pages.')
	})

	describe('text that looks like Markdown', () => {
		it.each([
			['# not a heading', String.raw`\# not a heading`],
			['> not a quote', String.raw`\> not a quote`],
			['- not a list', String.raw`\- not a list`],
			['a *b* _c_ **d**', String.raw`a \*b\* \_c\_ \*\*d\*\*`],
			['Array<T> and <b>', String.raw`Array\<T> and \<b>`],
			['&lt; stays', String.raw`\&lt; stays`],
			['[a](b)', String.raw`[a]\(b)`],
			['~~gone~~', String.raw`~\~gone\~\~`],
			[String.raw`C:\!`, String.raw`C:\\!`],
			['5~10 or 20~30 min', String.raw`5\~10 or 20\~30 min`],
			['[1]: https://a.com', String.raw`\[1]: https://a.com`],
			['[^1]: a note', String.raw`\[^1]: a note`],
			['[x] done', String.raw`\[x] done`],
			['Sum:\n=\n5', 'Sum:  \n\\=  \n5'],
			['a | b\n-|-\n1 | 2', 'a | b  \n\\-|-  \n1 | 2'],
			['1. # x', String.raw`1. \# x`],
			['rock `n roll', 'rock \\`n roll'],
		])('shows %s as it is', (text, expected) => {
			expect(paragraphs(text)).toBe(`# Term\n\n## In short\n\n${expected}`)
		})

		it.each([
			'max_wal_size',
			'2 * 3 < 7',
			'R&D',
			'a `snake_*case*` name',
			'see [1], C#',
			'https://en.wikipedia.org/wiki/Foo_(bar)_*',
			'about ~10 min',
		])('adds no backslash to %s', (text) => {
			expect(paragraphs(text)).toEndWith(`\n\n${text}`)
		})

		it('keeps the lines and step numbers of a worked example', () => {
			expect(paragraphs('1. Read\n2. Write')).toEndWith('\n\n1. Read  \n2. Write')
		})

		it('fences code that holds a fence of its own', () => {
			expect(answer([{ kind: 'code', heading: 'code', text: '```js\n1\n```' }])).toEndWith(
				'\n\n````\n```js\n1\n```\n````',
			)
		})

		it('keeps an idea of several lines on one title line', () => {
			expect(answer(anyBlocks, {}, { note: { text: 'One\n# two' } })).toStartWith('# One # two\n\n')
		})

		it('keeps the number sign at the end of a title', () => {
			expect(answer(anyBlocks, {}, { note: { text: 'A #' } })).toStartWith('# A \\#\n\n')
		})

		it.each([
			[' ', '[example.com/a]'],
			['https://a.com/__b__', String.raw`[https://a.com/\_\_b\_\_]`],
		])('shows a source titled "%s" as %s', (title, shown) => {
			expect(answer(anyBlocks, { sources: [{ title, url: 'https://example.com/a' }] })).toEndWith(
				`- ${shown}(https://example.com/a)`,
			)
		})

		it('keeps a source’s title and address inside its link', () => {
			expect(
				answer(anyBlocks, {
					sources: [{ title: String.raw`A [b\] c`, url: 'https://example.com/a_(b)?c=<d>' }],
				}),
			).toEndWith(String.raw`[A \[b\\\] c](https://example.com/a_%28b%29?c=%3Cd%3E)`)
		})
	})
})
