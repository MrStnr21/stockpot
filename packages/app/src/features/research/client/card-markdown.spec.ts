// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { describe, expect, it } from 'bun:test'
import { cardView, jobView, levelCard, levels } from '#tests/factories/card-views'
import { answer, context, markdownOf, source } from '#tests/setup/card-markdown'

import { formatIds } from '#/lib/format-ids'
import { cardRu } from '#/lib/i18n/card-ru'

import { blockTexts, type Block } from '../shared/blocks'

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

		it('holds every written level of a word, and nothing of one on its way', () => {
			const cards = ([1, 2, 3] as const).map((depth) => levelCard('vocabulary', depth))
			const [one, two, three] = cards.map((card) => ({ card }))
			const whole = markdownOf(cardView('vocabulary', { levels: levels(one, two, three) }))

			const plain = whole?.replaceAll('\\', '')
			const texts = cards.flatMap(({ blocks }) => blockTexts(blocks ?? []))

			expect(texts.filter((text) => plain?.includes(text) !== true)).toEqual([])
			expect(whole?.match(/^## .+$/gmu)).toEqual([
				'## Translation',
				'## Examples',
				'## Sentences to reuse',
				'## Typical mistake',
				'## Nuance',
				'## Practice',
				'## Sources',
			])

			expect(whole).not.toContain('### Nuance')

			const waiting = cardView('vocabulary', { levels: levels(one, { job: jobView() }) })

			expect(markdownOf(waiting)).not.toContain('## Nuance')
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

		expect(markdownOf(view, { ...context, strings: cardRu })).toContain('## Источники')
	})

	it('says when nobody can vouch for the pages next to the options', () => {
		const engine = 'agent-command'

		expect(answer(comparedWith(source.url), { engine })).toContain('The agent named these pages.')
		expect(answer(comparedWith(source.url))).not.toContain('The agent named these pages.')
		expect(answer(comparedWith(null), { engine })).not.toContain('The agent named these pages.')
	})
})
