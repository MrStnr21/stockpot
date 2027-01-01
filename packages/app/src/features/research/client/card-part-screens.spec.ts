// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { describe, expect, it } from 'bun:test'
import { cardView, jobView, levelCard, levels } from '#tests/factories/card-views'

import { cardEn } from '#/lib/i18n/card-en'

import type { FailureView } from '../shared/card-view'
import { cardLayout } from './card-panel'
import { bannerScreen, cardFooter, partScreens } from './card-part-screens'
import type { ScreenContext } from './card-screen'

const context: ScreenContext = {
	strings: cardEn,
	locale: 'en',
	timeZone: 'UTC',
	batchTime: '06:30',
}

function draftBanner(failure: FailureView | null, redoAt: string | null = null, isDraft = true) {
	const view = cardView('concept', {
		note: { status: 'ready' },
		levels: levels(
			{ card: levelCard('concept', 1) },
			{
				card: levelCard('concept', 2, { isDraft, redoAt }),
				job: redoAt === null ? null : jobView({ runAt: redoAt }),
				failure,
			},
		),
	})

	const part = cardLayout(view).parts.at(0)

	return part?.kind === 'blocks' ? bannerScreen(part, context) : null
}

describe('card part screens', () => {
	describe('the draft banner', () => {
		const rejected = { kind: 'auth', cause: null, attempts: 1, at: '2026-11-19T06:41:00Z' } as const
		const later = '2026-11-20T06:30:00Z'

		const redo = {
			key: 'redo',
			action: { kind: 'redo', depth: 2 },
			label: 'Rewrite now',
			variant: 'tonal',
			href: null,
		} as const

		const settings = { key: 'engineSettings', href: '/settings/engines' }

		it.each([null, { ...rejected, kind: 'timeout' }] as const)(
			'offers an immediate rewrite for an idle draft after %p',
			(failure) => {
				expect(draftBanner(failure)?.buttons).toEqual([redo])
			},
		)

		it.each([
			{ ...rejected, engine: 'gemini' },
			{ ...rejected, engine: 'agent-command' },
			{ ...rejected, kind: 'error', cause: 'no_engine' },
		] as const)('offers an immediate rewrite and links to settings after %p', (failure) => {
			expect(draftBanner(failure)?.buttons).toMatchObject([redo, settings])
		})

		it('offers no controls while a rewrite is waiting', () => {
			expect(draftBanner(null, later)?.buttons).toEqual([])
		})

		it('only links to settings when a failed now redo still has an older batch job', () => {
			expect(draftBanner(rejected, later)?.buttons).toMatchObject([settings])
		})

		it('has no banner for the finished level', () => {
			expect(draftBanner(null, null, false)).toBeNull()
		})
	})

	describe('a card with older levels', () => {
		const shared = { title: 'Docs', url: 'https://example.com/docs' }
		const other = { title: 'Paper', url: 'https://example.com/paper' }

		const view = cardView('technology', {
			note: { status: 'read' },
			levels: levels(
				{ card: levelCard('technology', 1, { sources: [shared], searchSuggestions: '<b>1</b>' }) },
				{
					card: levelCard('technology', 2, {
						sources: [other, { ...shared, supports: 'The limit' }],
						searchSuggestions: '<b>2</b>',
						engine: 'agent-command',
					}),
				},
				{ job: jobView({ runAt: '2199-11-20T06:30:00.000Z' }) },
			),
		})

		it('titles each further part and says when an awaited one comes', () => {
			const parts = partScreens(view, cardLayout(view), context)

			expect(parts).toMatchObject([
				{ kind: 'blocks', depth: 1, title: null },
				{ kind: 'blocks', depth: 2, title: 'In more depth', repeatsTitle: false },
				{
					kind: 'awaited',
					depth: 3,
					text: 'More that you asked for earlier is added here around 06:30.',
				},
			])
		})

		it('closes with each source once, every suggestion and who wrote each part', () => {
			const { sources, suggestions, metas } = cardFooter(view, cardLayout(view), context)

			expect(sources).toEqual([
				{ ...shared, supports: 'The limit', host: 'example.com/docs' },
				{ ...other, host: 'example.com/paper' },
			])
			expect(suggestions).toEqual(['<b>1</b>', '<b>2</b>'])
			expect(metas).toEqual([
				'Written by Gemini · 19 Nov, 06:31',
				'In more depth · written by the agent command · 19 Nov, 06:31',
			])
		})

		it('has no sources to show while the card waits', () => {
			const waiting = cardView('technology')

			expect(cardFooter(waiting, cardLayout(waiting), context)).toEqual({
				sources: null,
				suggestions: [],
				metas: [],
			})
		})
	})

	it('titles each level of a word, a waiting one over its panel', () => {
		const word = cardView('vocabulary', {
			note: { status: 'ready' },
			levels: levels(
				{ card: levelCard('vocabulary', 1) },
				{ card: levelCard('vocabulary', 2) },
				{ job: jobView() },
			),
		})

		expect(partScreens(word, cardLayout(word), context)).toMatchObject([
			{ kind: 'blocks', title: null },
			{ kind: 'blocks', title: 'Nuance', repeatsTitle: true },
			{
				kind: 'wait',
				title: 'Practice',
				screen: { title: 'Practice comes tonight', buttons: [{ label: 'Research now' }] },
			},
		])
	})
})
