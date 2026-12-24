// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

/*
 * The written levels of an opened card, as card-panel.ts puts them on it. A word shows one level at a
 * time; any other card shows the first and then the older ones as further parts.
 */
import type { CardView, FailureView, JobView, LevelCard, LevelView } from '../shared/card-view'

export type Depth = 1 | 2 | 3

export type CardFlag = 'draft' | 'unsure'

export interface BlocksPanel {
	readonly kind: 'blocks'
	readonly depth: Depth
	readonly card: LevelCard
	/** A draft wins over an unsure answer. */
	readonly banner: CardFlag | null
	/** A draft's failed redo: its level's failure; `null` for a finished card. */
	readonly redoFailure: FailureView | null
	/** Whether the card has a deeper level to try when the engine was not sure. */
	readonly canGoDeeper: boolean
}

/** A further part that was asked for before WEB-10 and is not written yet. */
export interface AwaitedPart {
	readonly kind: 'awaited'
	readonly depth: Depth
	readonly job: JobView
}

export type CardPart = BlocksPanel | AwaitedPart

function flagOf(card: LevelCard): CardFlag | null {
	if (card.isDraft) {
		return 'draft'
	}

	return card.isUncertain ? 'unsure' : null
}

/** Only a word's card has levels to pick and to ask for. */
export function hasLevels(view: CardView): boolean {
	return view.levelSet === 'word'
}

export function levelOf(view: CardView, depth: Depth): LevelView {
	return view.levels[depth - 1]
}

export function blocksPanel(view: CardView, depth: Depth): BlocksPanel | null {
	const { card, failure } = levelOf(view, depth)

	return card === null
		? null
		: {
				kind: 'blocks',
				depth,
				card,
				banner: flagOf(card),
				redoFailure: card.isDraft ? (failure ?? null) : null,
				canGoDeeper: hasLevels(view),
			}
}

/*
 * The older levels of a card without a switch. A level nobody asked for, or whose job failed, leaves
 * no trace: the first card is the whole answer and there is nothing to ask for again.
 */
export function cardParts(view: CardView): CardPart[] {
	if (hasLevels(view)) {
		return []
	}

	return ([2, 3] as const).flatMap((depth): CardPart[] => {
		const written = blocksPanel(view, depth)
		const { job } = levelOf(view, depth)

		if (written !== null) {
			return [written]
		}

		return job === null ? [] : [{ kind: 'awaited', depth, job }]
	})
}
