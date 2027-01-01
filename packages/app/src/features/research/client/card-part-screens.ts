// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

/* What a card draws one after the other: each written level with its banner, and the card's close. */
import type { CardSource, CardView, LevelCard } from '../shared/card-view'
import { bannerTexts, type BannerTexts } from './card-banner'
import type { BlocksPanel, CardLayout, WaitPanel } from './card-panel'
import {
	headingText,
	sourceLinks,
	waitControl,
	waitScreen,
	type ScreenContext,
	type SourceLink,
	type WaitControl,
	type WaitScreen,
} from './card-screen'
import { awaitedText, levelName, metaLine } from './card-text'

export interface BannerScreen extends BannerTexts {
	readonly buttons: readonly WaitControl[]
}

export function bannerScreen(panel: BlocksPanel, context: ScreenContext): BannerScreen | null {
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

export type PartScreen =
	/** A level's blocks; only a level after the first has a title. */
	| {
			readonly kind: 'blocks'
			readonly depth: BlocksPanel['depth']
			readonly title: string | null
			/** Whether the first block says the title again, as Nuance does: then it goes without its heading. */
			readonly repeatsTitle: boolean
			readonly banner: BannerScreen | null
			readonly card: LevelCard
	  }
	| { readonly kind: 'awaited'; readonly depth: BlocksPanel['depth']; readonly text: string }
	/** A word's level that was asked for and is not written. */
	| {
			readonly kind: 'wait'
			readonly depth: BlocksPanel['depth']
			readonly title: string
			readonly panel: WaitPanel
			readonly screen: WaitScreen
	  }

/** What the card draws one after the other: the first level, then the further ones. */
export function partScreens(
	view: CardView,
	{ panel, parts }: CardLayout,
	context: ScreenContext,
): PartScreen[] {
	const shown = panel.kind === 'blocks' ? [panel, ...parts] : parts

	return shown.map((part): PartScreen => {
		if (part.kind === 'awaited') {
			return { kind: 'awaited', depth: part.depth, text: awaitedText(part, context) }
		}

		const name = levelName(context.strings, view.levelSet, part.depth)

		if (part.kind === 'wait') {
			const screen = waitScreen(view, part, context)

			return { kind: 'wait', depth: part.depth, title: name, panel: part, screen }
		}

		const heading = part.card.blocks?.at(0)?.heading
		const title = part === panel ? null : name

		return {
			kind: 'blocks',
			depth: part.depth,
			title,
			repeatsTitle: heading !== undefined && headingText(context.strings, heading) === title,
			banner: bannerScreen(part, context),
			card: part.card,
		}
	})
}

function writtenPanels({ panel, parts }: CardLayout): BlocksPanel[] {
	return [panel, ...parts].filter((part) => part.kind === 'blocks')
}

export interface CardFooter {
	/** Each page once, or `null` while the card shows no text that could have sources. */
	readonly sources: readonly SourceLink[] | null
	/** Google's Search Suggestions of each level that has them. */
	readonly suggestions: readonly string[]
	/** Who wrote each level shown, and when. */
	readonly metas: readonly string[]
}

/** What closes the card, once for all its levels. */
export function cardFooter(view: CardView, layout: CardLayout, context: ScreenContext): CardFooter {
	const written = writtenPanels(layout)
	const byUrl = new Map<string, CardSource>()

	for (const source of written.flatMap(({ card }) => card.sources)) {
		const known = byUrl.get(source.url)

		// A later level may cite the page again; the entry that says what it backs tells more.
		if (known?.supports === undefined) {
			byUrl.set(source.url, known === undefined ? source : { ...known, ...source })
		}
	}

	const hasText = written.some(({ card }) => card.blocks !== null)

	return {
		sources: hasText || byUrl.size > 0 ? sourceLinks([...byUrl.values()]) : null,
		suggestions: written.flatMap(({ card }) => card.searchSuggestions ?? []),
		metas: written.map((panel) => metaLine(view, panel, context)),
	}
}
