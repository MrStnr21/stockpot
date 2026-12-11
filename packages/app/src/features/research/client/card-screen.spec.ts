// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { describe, expect, it } from 'bun:test'
import { cardView, jobView, levelCard, levels } from '#tests/factories/card-views'

import { cardEn } from '#/lib/i18n/card-en'
import { cardRu } from '#/lib/i18n/card-ru'

import { blockHeadings } from '../shared/blocks'
import type { CardView, FailureView } from '../shared/card-view'
import { actionControls } from './card-action-controls'
import { cardLayout } from './card-panel'
import {
	bannerScreen,
	canArchive,
	headingText,
	levelControls,
	readingTime,
	senseLine,
	showsNoSources,
	sourceLinks,
	suggestionsDocument,
	waitScreen,
	type ScreenContext,
} from './card-screen'

const context: ScreenContext = {
	strings: cardEn,
	locale: 'en',
	timeZone: 'UTC',
	batchTime: '06:30',
}

const facts = { partOfSpeech: 'noun', difficulty: 'medium', youglish: null } as const

function ready(changes: Partial<CardView['note']> = {}) {
	const card = levelCard('vocabulary', 1)

	return cardView('vocabulary', { note: { status: 'ready', ...changes }, levels: levels({ card }) })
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

	return bannerScreen(cardLayout(view, 2), context)
}

describe('card screen', () => {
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

	it.each([cardEn, cardRu])('names every block heading', (strings) => {
		const headings = blockHeadings.map((heading) => headingText(strings, heading))

		expect(headings.every((text) => text.trim() !== '')).toBe(true)
	})

	it('puts a word’s part of speech before its sense', () => {
		expect(senseLine({ ...ready(), sense: 'a lucky find', facts })).toBe('noun · a lucky find')
		expect(senseLine({ ...ready(), sense: 'a lucky find' })).toBe('a lucky find')
		expect(senseLine(ready())).toBeNull()
	})

	it('counts the reading time', () => {
		expect([
			readingTime(cardEn, { ...ready(), readingMinutes: 1 }),
			readingTime(cardEn, { ...ready(), readingMinutes: 6 }),
			readingTime(cardEn, ready()),
		]).toEqual(['1 min', '6 min', null])
	})

	it('names the levels, marks the one shown, and dots the ones on their way', () => {
		const view = cardView('vocabulary', {
			note: { status: 'ready' },
			levels: levels({ card: levelCard('vocabulary', 1) }, { job: jobView() }),
		})

		expect(levelControls(view, cardLayout(view, 1), cardEn)).toEqual([
			{ depth: 1, label: 'Card', selected: true, muted: false, dot: null, dotLabel: null },
			{ depth: 2, label: 'Nuance', selected: false, muted: true, dot: 'queued', dotLabel: 'Waits' },
			{ depth: 3, label: 'Practice', selected: false, muted: true, dot: null, dotLabel: null },
		])
	})

	it('offers Try again and Change category on a failed card', () => {
		const view = cardView('concept', { note: { status: 'failed' } })
		const { panel } = cardLayout(view, 1)
		const screen = panel.kind === 'wait' ? waitScreen(view, panel, context) : null

		expect(screen?.buttons).toEqual([
			{
				key: 'tryAgain',
				label: 'Try again',
				variant: 'primary',
				action: { kind: 'research' },
				href: null,
			},
			{
				key: 'changeCategory',
				label: 'Change category',
				variant: 'outline',
				action: null,
				href: null,
			},
		])
	})

	it('links directly to Engine settings', () => {
		const failure = {
			kind: 'error',
			cause: 'no_engine',
			attempts: 1,
			at: '2026-11-19T06:41:00Z',
		} as const

		const view = cardView('concept', { note: { status: 'failed' }, research: { failure } })
		const { panel } = cardLayout(view, 1)
		const screen = panel.kind === 'wait' ? waitScreen(view, panel, context) : null

		expect(screen?.buttons[1]).toEqual({
			key: 'engineSettings',
			label: 'Engine settings',
			variant: 'outline',
			action: null,
			href: '/settings/engines',
		})
	})

	it.each(['researchNow', 'researchLevel', 'retryLevel'] as const)(
		'keeps %s as an action',
		(button) => {
			const view = cardView('concept')
			const { panel } = cardLayout(view, 1)

			const screen =
				panel.kind === 'wait' ? waitScreen(view, { ...panel, buttons: [button] }, context) : null

			expect(screen?.buttons).toMatchObject([{ key: button, href: null }])
		},
	)

	it('retries a failed level with the deeper research action', () => {
		const view = cardView('vocabulary', {
			note: { status: 'ready' },
			levels: levels(
				{ card: levelCard('vocabulary', 1) },
				{ card: levelCard('vocabulary', 2) },
				{ failure: { kind: 'error', cause: null, attempts: 1, at: '2026-11-19T06:41:00Z' } },
			),
		})

		const { panel } = cardLayout(view, 3)
		const screen = panel.kind === 'wait' ? waitScreen(view, panel, context) : null

		expect(screen?.buttons).toEqual([
			{
				key: 'retryLevel',
				label: 'Try again',
				variant: 'primary',
				action: { kind: 'researchLevel' },
				href: null,
			},
		])
	})

	it('labels Keep as Kept on a kept note, and waits while an action runs', () => {
		const kept = cardLayout(ready({ isKept: true }), 1)

		expect(actionControls(kept, cardEn, true).map(({ label, tone }) => `${label} ${tone}`)).toEqual(
			['Got it accent', 'Deeper default', 'Kept accent', 'Delete default'],
		)
		expect(actionControls(kept, cardEn, false).every(({ disabled }) => disabled)).toBe(true)
	})

	it('shows a source by host and path', () => {
		expect(
			sourceLinks([
				{ title: 'Docs', url: 'https://www.example.com/docs/' },
				{ title: 'Home', url: 'https://example.org' },
			]).map(({ host }) => host),
		).toEqual(['example.com/docs', 'example.org'])
	})

	it('says a card has no sources, except a word’s', () => {
		expect([showsNoSources(cardView('brief')), showsNoSources(cardView('vocabulary'))]).toEqual([
			true,
			false,
		])
	})

	it('offers Archive where the owner may archive', () => {
		expect([
			canArchive(ready()),
			canArchive(ready({ status: 'researching' })),
			canArchive(ready({ status: 'archived' })),
		]).toEqual([true, false, false])
	})

	it('loads nothing before a tap, opens suggestion links in a new tab and sends no referrer', () => {
		const html = '<style>.chip{color:red}</style><a href="https://google.com/search?q=x">x</a>'

		expect(suggestionsDocument(html)).toBe(
			[
				'<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; img-src data:">',
				'<base target="_blank"><meta name="referrer" content="no-referrer">',
				html,
			].join(''),
		)
	})
})
