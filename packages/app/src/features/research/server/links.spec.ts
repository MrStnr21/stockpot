// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { describe, expect, it } from 'bun:test'
import {
	briefCardFactory,
	citedSourceFactory,
	optionFactory,
	reportCardFactory,
	sourceFactory,
	vocabularyCardFactory,
} from '#tests/factories/cards'

import type { LinkOutcome } from '#/server/links/open-link'

import { checkSources } from './links'

const opened = { kind: 'open', status: 200 } as const

const groundingUrl = 'https://vertexaisearch.cloud.google.com/grounding-api-redirect/source'

describe('checkSources', () => {
	const { signal } = new AbortController()

	it('checks sources in parallel and keeps open sources in card order', async () => {
		const first = citedSourceFactory.build()
		const dead = citedSourceFactory.build()
		const refused = citedSourceFactory.build()
		const last = citedSourceFactory.build()
		const card = briefCardFactory.build({ sources: [first, dead, refused, last] })
		const firstLink = Promise.withResolvers<LinkOutcome>()

		const outcomes = new Map<string, LinkOutcome>([
			[dead.url, { kind: 'dead', reason: 'HTTP 404' }],
			[refused.url, { kind: 'refused', reason: 'non-public address' }],
			[last.url, opened],
		])

		const calls: { url: string; sameSignal: boolean }[] = []

		const checked = checkSources(card, {
			format: 'brief',
			signal,
			open: async (url, linkSignal) => {
				calls.push({ url, sameSignal: linkSignal === signal })

				return outcomes.get(url) ?? firstLink.promise
			},
		})

		const started = [...calls]
		firstLink.resolve(opened)

		expect({ card: await checked, started }).toEqual({
			card: { ...card, sources: [first, last] },
			started: card.sources.map(({ url }) => ({ url, sameSignal: true })),
		})
	})

	it('checks a duplicate URL once and keeps the first title', async () => {
		const first = citedSourceFactory.build()
		const duplicate = citedSourceFactory.build({ url: first.url })
		const card = briefCardFactory.build({ sources: [first, duplicate] })
		const calls: string[] = []

		const checked = await checkSources(card, {
			format: 'brief',
			signal,
			open: async (url) => {
				calls.push(url)

				return opened
			},
		})

		expect({ card: checked, calls }).toEqual({
			card: { ...card, sources: [first] },
			calls: [first.url],
		})
	})

	it('keeps Gemini grounding redirects without opening them', async () => {
		const grounding = citedSourceFactory.build({ url: groundingUrl })
		const card = briefCardFactory.build({ sources: [grounding] })

		const checked = await checkSources(card, {
			format: 'brief',
			signal,
			open: async () => {
				throw new Error('A grounding redirect must stay unchecked')
			},
		})

		expect(checked).toEqual(card)
	})

	it.each([
		'http://vertexaisearch.cloud.google.com/grounding-api-redirect/source',
		'https://vertexaisearch.cloud.google.com.example/grounding-api-redirect/source',
		'https://vertexaisearch.cloud.google.com/grounding-api-redirect',
	])('checks %s as an ordinary link', async (url) => {
		const card = briefCardFactory.build({ sources: [citedSourceFactory.build({ url })] })

		const checked = await checkSources(card, {
			format: 'brief',
			signal,
			open: async () => ({ kind: 'dead', reason: 'HTTP 404' }),
		})

		expect(checked).toEqual({ ...card, sources: [], uncertain: true })
	})

	it('marks a card that came without sources uncertain', async () => {
		const card = briefCardFactory.build({ sources: [] })

		const checked = await checkSources(card, { format: 'brief', signal, open: async () => opened })

		expect(checked).toEqual({ ...card, uncertain: true })
	})

	it.each([false, true])(
		'leaves the engine’s own flag (%p) on a word that came without sources',
		async (uncertain) => {
			const card = vocabularyCardFactory.build({ sources: [], uncertain })

			const checked = await checkSources(card, {
				format: 'vocabulary',
				signal,
				open: async () => opened,
			})

			expect(checked).toEqual(card)
		},
	)

	it('marks a word uncertain when none of the sources it cites opens', async () => {
		const card = vocabularyCardFactory.build({ sources: sourceFactory.buildList(2) })

		const checked = await checkSources(card, {
			format: 'vocabulary',
			signal,
			open: async () => ({ kind: 'dead', reason: 'HTTP 404' }),
		})

		expect(checked).toEqual({ ...card, sources: [], uncertain: true })
	})

	it('keeps a card uncertain when a source opens', async () => {
		const card = briefCardFactory.build({ uncertain: true })

		const checked = await checkSources(card, { format: 'brief', signal, open: async () => opened })

		expect(checked).toEqual(card)
	})

	it('checks the pages of the options too, and marks one that does not open as not checked', async () => {
		const [current, gone, unchecked] = [
			optionFactory.build(),
			optionFactory.build(),
			optionFactory.build({ source: null }),
		]

		const existing = [current, gone, unchecked]
		const card = reportCardFactory.build({ existing })

		const checked = await checkSources(card, {
			format: 'brief',
			signal,
			open: async (url) => (url === gone.source ? { kind: 'dead', reason: 'HTTP 404' } : opened),
		})

		expect(checked).toEqual({ ...card, existing: [current, { ...gone, source: null }, unchecked] })
	})

	it('opens a page once when a source and an option share it', async () => {
		const source = citedSourceFactory.build()
		const alternatives = optionFactory.buildList(2, { source: source.url })
		const card = briefCardFactory.build({ sources: [source], alternatives })
		const calls: string[] = []

		const checked = await checkSources(card, {
			format: 'brief',
			signal,
			open: async (url) => {
				calls.push(url)

				return opened
			},
		})

		expect({ checked, calls }).toEqual({ checked: card, calls: [source.url] })
	})

	it('propagates a rejected link check', async () => {
		const card = briefCardFactory.build()
		const reason = new Error('Link check stopped')

		const checked = checkSources(card, {
			format: 'brief',
			signal,
			open: async () => {
				throw reason
			},
		})

		await expect(checked).rejects.toBe(reason)
	})

	it('rejects an already stopped job even without links to check', async () => {
		const card = briefCardFactory.build({ sources: [] })
		const reason = new Error('Job stopped')

		const checked = checkSources(card, {
			format: 'brief',
			signal: AbortSignal.abort(reason),
			open: async () => opened,
		})

		await expect(checked).rejects.toBe(reason)
	})
})
