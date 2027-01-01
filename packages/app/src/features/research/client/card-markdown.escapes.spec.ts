// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { describe, expect, it } from 'bun:test'
import { answer, anyBlocks } from '#tests/setup/card-markdown'

function paragraphs(...given: string[]) {
	return answer([{ kind: 'text', heading: 'inShort', paragraphs: given }])
}

describe('cardMarkdown with text that looks like Markdown', () => {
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
