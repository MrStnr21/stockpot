// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import type { CardView } from '../shared/card-view'

/** A step of an idea's research while it runs: done, in progress, or still to come. */
export interface ResearchStep {
	readonly key: 'planning' | 'search' | 'write' | 'split' | 'searching' | 'searched' | 'writing'
	readonly state: 'done' | 'active' | 'todo'
	/** The questions or pages the step names, if any. */
	readonly count: number | null
}

/** An idea's research steps from its progress (board 10); none without progress. */
export function researchSteps(view: CardView): ResearchStep[] | null {
	const { progress } = view.research

	if (view.levelSet !== 'report' || progress === null) {
		return null
	}

	const { step, questions, pages } = progress

	if (step === 'planning') {
		return [
			{ key: 'planning', state: 'active', count: null },
			{ key: 'search', state: 'todo', count: null },
			{ key: 'write', state: 'todo', count: null },
		]
	}

	const split = { key: 'split', state: 'done', count: questions } as const

	if (step === 'searching') {
		return [
			split,
			{ key: 'searching', state: 'active', count: pages },
			{ key: 'write', state: 'todo', count: null },
		]
	}

	return [
		split,
		{ key: 'searched', state: 'done', count: pages },
		{ key: 'writing', state: 'active', count: null },
	]
}
