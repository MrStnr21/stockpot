// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

/*
 * What an opened card shows (the Cards boards, DES-3's decisions, WEB-10 and WEB-14): the blocks of a
 * written card, or a wait panel that says why there are none yet, then its further levels, the flag and
 * the actions. Every card is read from top to bottom. A word can still be asked for its next level; any
 * other card is one answer, and only levels written for it before WEB-10 follow. Pure, so every format
 * in every state is checked by a spec; card-text.ts turns the result into words.
 */
import type { CardView, JobView } from '../shared/card-view'
import {
	answerParts,
	blocksPanel,
	hasLevels,
	levelOf,
	type AnswerPart,
	type BlocksPanel,
	type CardFlag,
	type Depth,
} from './card-parts'
import { researchSteps, type ResearchStep } from './card-steps'

export type { AwaitedPart, BlocksPanel, CardFlag, Depth } from './card-parts'

const depths = [1, 2, 3] as const satisfies readonly Depth[]

/** Why a level shows no blocks, as the wait panel says it. */
export type WaitReason =
	/** Level 1 waits for tonight's run (board 07). */
	| 'new'
	/** Level 1 waits in the queue (board 08). */
	| 'queued'
	/** Level 1 is being written (boards 09, 10). */
	| 'researching'
	/** Level 1 could not be written (board 11). */
	| 'failed'
	/** Deeper asked for this level in tonight's run (board 15). */
	| 'levelTonight'
	/** Research now asked for this level and it waits in the queue. */
	| 'levelQueued'
	| 'levelResearching'
	/** A deeper level's last job failed. */
	| 'levelFailed'

export type WaitButton =
	'researchNow' | 'researchLevel' | 'tryAgain' | 'retryLevel' | 'changeCategory' | 'engineSettings'

export interface WaitPanel {
	readonly kind: 'wait'
	readonly reason: WaitReason
	readonly depth: Depth
	readonly tone: 'default' | 'danger'
	readonly icon: 'clock' | 'spinner' | 'alert'
	readonly buttons: readonly WaitButton[]
	/** An idea's research steps while they are known. */
	readonly steps: readonly ResearchStep[] | null
	/** A skeleton holds the card's place while an engine writes it. */
	readonly skeleton: boolean
	readonly job: JobView | null
}

export type CardPanel = WaitPanel | BlocksPanel

/** A word's further level that is not written: on its way, or failed. */
export type CardPart = AnswerPart | WaitPanel

export type ActionKey = 'keep' | 'got'

export interface ActionView {
	readonly key: ActionKey
	readonly disabled: boolean
	/** Whether the note is kept. */
	readonly pressed: boolean
}

export interface CardLayout {
	readonly panel: CardPanel
	/** What follows the panel: the further levels that are written, on their way or failed. */
	readonly parts: readonly CardPart[]
	/** The flag badge next to the status. */
	readonly flag: CardFlag | null
	/** The action bar; only a written card has one. */
	readonly actions: readonly ActionView[] | null
	/** Deeper in More: `null` for a card without further levels, and until the first is written. */
	readonly deeper: { readonly disabled: boolean } | null
}

/** Level 1 is being written: its note says so, or its job runs. */
function firstResearching(view: CardView): boolean {
	return view.note.status === 'researching' || view.levels[0].job?.state === 'researching'
}

/** The deepest level written, 0 for none. */
function deepestWritten(view: CardView): 0 | Depth {
	return depths.findLast((depth) => levelOf(view, depth).card !== null) ?? 0
}

interface WaitParts {
	readonly reason: WaitReason
	readonly tone?: 'default' | 'danger'
	readonly icon: WaitPanel['icon']
	readonly buttons?: readonly WaitButton[]
	readonly steps?: readonly ResearchStep[] | null
	readonly skeleton?: boolean
}

function wait(depth: Depth, job: JobView | null, parts: WaitParts): WaitPanel {
	return {
		kind: 'wait',
		depth,
		job,
		tone: parts.tone ?? 'default',
		buttons: parts.buttons ?? [],
		steps: parts.steps ?? null,
		skeleton: parts.skeleton ?? false,
		reason: parts.reason,
		icon: parts.icon,
	}
}

function firstLevelWait(view: CardView): WaitPanel {
	const [{ job }] = view.levels

	if (view.note.status === 'failed') {
		return wait(1, job, {
			reason: 'failed',
			tone: 'danger',
			icon: 'alert',
			buttons: [
				'tryAgain',
				view.research.failure?.cause === 'no_engine' ? 'engineSettings' : 'changeCategory',
			],
		})
	}

	if (firstResearching(view)) {
		return wait(1, job, {
			reason: 'researching',
			icon: 'spinner',
			steps: researchSteps(view),
			skeleton: true,
		})
	}

	if (view.note.status === 'queued' || job !== null) {
		return wait(1, job, { reason: 'queued', icon: 'clock' })
	}

	return wait(1, job, { reason: 'new', icon: 'clock', buttons: ['researchNow'] })
}

/** Why a word's further level is not written; `null` when nothing is on its way. */
function deeperLevelWait(view: CardView, depth: 2 | 3): WaitPanel | null {
	const level = levelOf(view, depth)
	const { job } = level

	if (job?.state === 'researching') {
		return wait(depth, job, { reason: 'levelResearching', icon: 'spinner', skeleton: true })
	}

	if (job?.priority === 'now') {
		return wait(depth, job, { reason: 'levelQueued', icon: 'clock' })
	}

	const isNext = depth === deepestWritten(view) + 1
	const failure = level.failure ?? null

	if (isNext && failure !== null) {
		return wait(depth, job, {
			reason: 'levelFailed',
			tone: 'danger',
			icon: 'alert',
			buttons:
				failure.cause === 'no_engine' || failure.kind === 'auth'
					? ['retryLevel', 'engineSettings']
					: ['retryLevel'],
		})
	}

	return job === null
		? null
		: wait(depth, job, { reason: 'levelTonight', icon: 'clock', buttons: ['researchLevel'] })
}

/** A word's further levels, in order: each written one, and why one that was asked for is not there. */
function wordParts(view: CardView): CardPart[] {
	return ([2, 3] as const).flatMap((depth) => {
		const part = blocksPanel(view, depth) ?? deeperLevelWait(view, depth)

		return part === null ? [] : [part]
	})
}

/** Got it is last, under the right thumb. Delete and Deeper are in More (WEB-14). */
function cardActions(view: CardView): ActionView[] {
	return [
		{ key: 'keep', disabled: false, pressed: view.note.isKept },
		{ key: 'got', disabled: view.note.status !== 'ready', pressed: false },
	]
}

/** Everything the opened card draws, apart from its texts. */
export function cardLayout(view: CardView): CardLayout {
	const panel = blocksPanel(view, 1) ?? firstLevelWait(view)
	const isWritten = panel.kind === 'blocks'

	return {
		panel,
		parts: hasLevels(view) ? wordParts(view) : answerParts(view),
		flag: isWritten ? panel.banner : null,
		actions: isWritten ? cardActions(view) : null,
		deeper: isWritten && hasLevels(view) ? { disabled: view.levels[2].card !== null } : null,
	}
}
