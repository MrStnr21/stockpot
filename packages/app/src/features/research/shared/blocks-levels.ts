// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

/*
 * Which blocks each format's level becomes, in the order the Cards boards draw them. Only types come
 * from the formats: their module derives JSON Schemas at runtime, which the browser must not load.
 */
import type { FormatId } from '#/lib/format-ids'
import type { Depth } from '#/server/engines/contract'

import {
	compareBlock,
	examplesBlock,
	exercisesBlock,
	itemsBlock,
	pairsBlock,
	plainBlock,
	textBlock,
	type Block,
	type CompareItem,
} from './blocks'
import type { Card } from './formats'

/**
 * A stored card body: the engine's answer without its sources and its `uncertain` flag. It spreads
 * over unions, so `CardBody<FormatId, Depth>` is any one body rather than their common fields.
 */
export type CardBody<F extends FormatId, D extends Depth> = F extends FormatId
	? D extends Depth
		? Omit<Card<F, D>, 'sources' | 'uncertain'>
		: never
	: never

type LevelBlocks = { [F in FormatId]: { [D in Depth]: (body: CardBody<F, D>) => Block[] } }

/** The options as a table, or the one sentence that says why there are none. */
function optionsBlock(
	heading: 'options' | 'existing',
	options: readonly CompareItem[],
	none: string | null,
): Block[] {
	const table = compareBlock(heading, options)

	return table.length === 0 ? textBlock(heading, none) : table
}

function answer(body: CardBody<'technology', 1>): Block[] {
	return [
		...textBlock('inShort', body.summary),
		...textBlock('howItWorks', body.howItWorks),
		...textBlock('example', body.example),
		...plainBlock('code', 'code', body.code),
		...itemsBlock('list', 'seenIn', body.seenIn),
		...itemsBlock('list', 'tradeoffs', body.tradeoffs),
		...optionsBlock('options', body.alternatives, body.noAlternatives),
		...textBlock('howToUse', body.howToUse),
	]
}

function deeper(body: CardBody<'technology', 2>): Block[] {
	return [
		...textBlock('howItWorks', body.howItWorks),
		...itemsBlock('list', 'tradeoffs', body.tradeoffs),
	]
}

function handsOn(body: CardBody<'technology', 3>): Block[] {
	return [
		...itemsBlock('steps', 'steps', body.steps),
		...plainBlock('code', 'example', body.example),
	]
}

const levelBlocks: LevelBlocks = {
	vocabulary: {
		1: (body) => [
			...textBlock('translation', body.translation),
			...examplesBlock('examples', body.examples),
			...itemsBlock('list', 'modelSentences', body.modelSentences),
			...plainBlock('note', 'mistake', body.mistake),
		],
		2: (body) => [
			...textBlock('nuance', body.nuance),
			...pairsBlock(
				'synonyms',
				body.synonyms.map(({ word, difference }) => ({ name: word, note: difference })),
			),
			...itemsBlock('tags', 'collocations', body.collocations),
		],
		3: (body) => exercisesBlock('exercises', body.exercises),
	},
	technology: { 1: answer, 2: deeper, 3: handsOn },
	comparison: { 1: answer, 2: deeper, 3: handsOn },
	concept: { 1: answer, 2: deeper, 3: handsOn },
	report: {
		1: (body) => [
			...textBlock('inShort', body.summary),
			...textBlock('background', body.background),
			...textBlock('example', body.example),
			...optionsBlock('existing', body.existing, body.noExisting),
			...pairsBlock(
				'approaches',
				body.approaches.map(({ name, tradeoff }) => ({ name, note: tradeoff })),
			),
			...textBlock('recommendation', body.recommendation),
			...itemsBlock('list', 'risks', body.risks),
			...itemsBlock('steps', 'firstSteps', body.firstSteps),
			...itemsBlock('list', 'gaps', body.gaps),
		],
		2: (body) => [
			...textBlock('recommendation', body.recommendation),
			...textBlock('architecture', body.architecture),
			...itemsBlock('list', 'unknowns', body.unknowns),
			...textBlock('effort', body.effort),
		],
		3: (body) => [
			...textBlock('prototype', body.prototype),
			...pairsBlock(
				'milestones',
				body.milestones.map(({ name, outcome }) => ({ name, note: outcome })),
			),
			...itemsBlock('tags', 'tools', body.tools),
		],
	},
	brief: {
		1: (body) => [
			...textBlock('explanation', body.explanation),
			...optionsBlock('options', body.alternatives, body.noAlternatives),
		],
		2: deeper,
		3: handsOn,
	},
}

/** The blocks of a body that passed its level's schema. */
export function cardBlocks<F extends FormatId, D extends Depth>(
	format: F,
	depth: D,
	body: CardBody<F, D>,
): Block[] {
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- SAFETY: levelBlocks maps every format and depth to the function for exactly that body.
	const blocksOf = levelBlocks[format][depth] as (body: CardBody<F, D>) => Block[]

	return blocksOf(body)
}
