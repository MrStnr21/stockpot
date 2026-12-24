// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import type { CardMessages } from '#/lib/i18n/card-en'

import type { BlockHeading } from './blocks'

const headingKeys = {
	translation: 'headingTranslation',
	examples: 'headingExamples',
	modelSentences: 'headingModelSentences',
	mistake: 'headingMistake',
	nuance: 'headingNuance',
	synonyms: 'headingSynonyms',
	collocations: 'headingCollocations',
	exercises: 'headingExercises',
	whatItIs: 'headingWhatItIs',
	analogy: 'headingAnalogy',
	relevance: 'headingRelevance',
	alternatives: 'headingAlternatives',
	worksWith: 'headingWorksWith',
	explanation: 'headingExplanation',
	example: 'headingExample',
	seenIn: 'headingSeenIn',
	inShort: 'headingInShort',
	existing: 'headingExisting',
	approaches: 'headingApproaches',
	risks: 'headingRisks',
	firstSteps: 'headingFirstSteps',
	gaps: 'headingGaps',
	howItWorks: 'headingHowItWorks',
	tradeoffs: 'headingTradeoffs',
	steps: 'headingSteps',
	recommendation: 'headingRecommendation',
	architecture: 'headingArchitecture',
	unknowns: 'headingUnknowns',
	effort: 'headingEffort',
	prototype: 'headingPrototype',
	milestones: 'headingMilestones',
	tools: 'headingTools',
	code: 'headingCode',
	options: 'headingOptions',
	howToUse: 'headingHowToUse',
	background: 'headingBackground',
} as const satisfies Record<BlockHeading, keyof CardMessages>

export function headingText(strings: CardMessages, heading: BlockHeading): string {
	return strings[headingKeys[heading]]
}
