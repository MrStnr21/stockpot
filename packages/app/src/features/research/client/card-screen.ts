// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

/*
 * The opened card's words and controls as its components draw them: everything the markup shows
 * that is not a field of the view, worked out here so the components only bind it.
 */
import type { CardMessages } from '#/lib/i18n/card-en'

import type { CardSource, CardView, LevelCard } from '../shared/card-view'
import type { CardAction } from './card-actions'
import { bannerTexts, type BannerTexts } from './card-banner'
import type { CardLayout, LevelTab, WaitButton, WaitPanel } from './card-panel'
import { stepText } from './card-steps'
import {
	counted,
	levelName,
	metaLine,
	waitTexts,
	type TextContext,
	type WaitTexts,
} from './card-text'

export { headingText } from '../shared/block-headings'

export interface ScreenContext extends TextContext {
	readonly strings: CardMessages
}

export interface LevelControl {
	readonly depth: LevelTab['depth']
	readonly label: string
	readonly selected: boolean
	/** Not written yet: drawn fainter. */
	readonly muted: boolean
	readonly dot: 'queued' | 'researching' | null
	readonly dotLabel: string | null
}

export type BannerButton = 'redo' | 'engineSettings'

/** A card control can run an action, open the category sheet or navigate to a page. */
export interface WaitControl {
	readonly key: WaitButton | BannerButton
	readonly label: string
	readonly variant: 'primary' | 'tonal' | 'outline'
	readonly action: CardAction | null
	readonly href: string | null
}

export interface SourceLink extends CardSource {
	/** The address as the card shows it: host and path, no scheme. */
	readonly host: string
}

const difficultyKeys = { easy: 'easy', medium: 'medium', hard: 'hard' } as const

/** The line under the title: a word's part of speech before its sense. */
export function senseLine(view: CardView): string | null {
	if (view.sense === null) {
		return null
	}

	return view.facts === null ? view.sense : `${view.facts.partOfSpeech} · ${view.sense}`
}

export function difficultyText(strings: CardMessages, view: CardView): string | null {
	return view.facts === null ? null : strings[difficultyKeys[view.facts.difficulty]]
}

export function readingTime(strings: CardMessages, view: CardView): string | null {
	const minutes = view.readingMinutes

	return minutes === null ? null : counted(strings.minutesOne, strings.minutesOther, minutes)
}

export function levelControls(
	view: CardView,
	layout: CardLayout,
	strings: CardMessages,
): LevelControl[] {
	const shown = layout.panel.depth

	return (layout.levels ?? []).map(({ depth, state }) => {
		const dot = state === 'queued' || state === 'researching' ? state : null

		return {
			depth,
			label: levelName(strings, view.levelSet, depth),
			selected: depth === shown,
			muted: state !== 'ready',
			dot,
			dotLabel: dot === null ? null : strings[dot === 'queued' ? 'levelWaits' : 'levelWriting'],
		}
	})
}

const waitButtons = {
	researchNow: { label: 'researchNow', variant: 'tonal', action: { kind: 'research' }, href: null },
	researchLevel: {
		label: 'researchNow',
		variant: 'tonal',
		action: { kind: 'researchLevel' },
		href: null,
	},
	tryAgain: { label: 'tryAgain', variant: 'primary', action: { kind: 'research' }, href: null },
	retryLevel: {
		label: 'tryAgain',
		variant: 'primary',
		action: { kind: 'researchLevel' },
		href: null,
	},
	changeCategory: { label: 'changeCategory', variant: 'outline', action: null, href: null },
	// Keep the path here so research can link to the page without importing the settings feature.
	engineSettings: {
		label: 'engineSettings',
		variant: 'outline',
		action: null,
		href: '/settings/engines',
	},
} as const satisfies Record<
	WaitButton,
	{ label: keyof CardMessages } & Pick<WaitControl, 'variant' | 'action' | 'href'>
>

function waitControl(key: WaitButton, strings: CardMessages): WaitControl {
	const { label, variant, action, href } = waitButtons[key]

	return { key, label: strings[label], variant, action, href }
}

export interface WaitScreen extends WaitTexts {
	readonly steps: readonly { readonly text: string; readonly state: string }[] | null
	readonly buttons: readonly WaitControl[]
}

export function waitScreen(view: CardView, panel: WaitPanel, context: ScreenContext): WaitScreen {
	const { strings } = context

	return {
		...waitTexts(view, panel, context),
		steps:
			panel.steps?.map((step) => ({ text: stepText(strings, step), state: step.state })) ?? null,
		buttons: panel.buttons.map((key) => waitControl(key, strings)),
	}
}

export interface BannerScreen extends BannerTexts {
	readonly buttons: readonly WaitControl[]
}

export function bannerScreen({ panel }: CardLayout, context: ScreenContext): BannerScreen | null {
	if (panel.kind !== 'blocks') {
		return null
	}

	const texts = bannerTexts(panel, context)

	if (texts === null) {
		return null
	}

	const { card, depth, redoFailure } = panel
	const buttons: WaitControl[] = []

	if (card.isDraft) {
		if (card.redoAt === null) {
			buttons.push({
				key: 'redo',
				label: context.strings.rewriteNow,
				variant: 'tonal',
				action: { kind: 'redo', depth },
				href: null,
			})
		}

		if (redoFailure?.kind === 'auth' || redoFailure?.cause === 'no_engine') {
			buttons.push(waitControl('engineSettings', context.strings))
		}
	}

	return { ...texts, buttons }
}

export function metaScreen(view: CardView, layout: CardLayout, context: ScreenContext): string {
	return layout.panel.kind === 'blocks' ? metaLine(view, layout.panel, context) : ''
}

/** An address as the card shows it: host and path; one that does not parse shows as stored. */
export function shownAddress(url: string): string {
	try {
		const parsed = new URL(url)

		return `${parsed.host.replace(/^www\./u, '')}${parsed.pathname.replace(/\/$/u, '')}`
	} catch {
		return url
	}
}

/** The sources with the addresses they show. */
export function sourceLinks(sources: readonly CardSource[]): SourceLink[] {
	return sources.map((source) => ({ ...source, host: shownAddress(source.url) }))
}

/**
 * The agent command reports no page it opened, so a link next to an option is only its word. Gemini
 * reports them, and an engine that cannot search names none (docs/engines.md, "Links").
 */
export function optionPagesNote(
	{ engine }: Pick<LevelCard, 'engine'>,
	strings: CardMessages,
): string | null {
	return engine === 'agent-command' ? strings.optionPagesUnconfirmed : null
}

/** Whether a card with no sources says so: every format but a word's (board 13 against 01). */
export function showsNoSources(view: CardView): boolean {
	return view.levelSet !== 'word'
}

/** The owner may archive a note from these statuses (notes `ownerTransitions`). */
export function canArchive(view: CardView): boolean {
	return ['new', 'ready', 'read', 'failed'].includes(view.note.status)
}

/** The frame loads nothing on its own: inline styles and `data:` images only, until a link is tapped. */
const suggestionsPolicy = "default-src 'none'; style-src 'unsafe-inline'; img-src data:"

/*
 * Google's Search Suggestions as the frame's document, unmodified after three tags: nothing loads
 * from elsewhere before a tap, links open a new tab, and no page they open learns this instance's
 * address.
 */
export function suggestionsDocument(html: string): string {
	return [
		`<meta http-equiv="Content-Security-Policy" content="${suggestionsPolicy}">`,
		'<base target="_blank"><meta name="referrer" content="no-referrer">',
		html,
	].join('')
}
