// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

/*
 * The blocks of a first card written up to prompt version 3, as the Cards boards draw them, so that a
 * card an instance already holds keeps reading as it did. New cards go through blocks-levels.ts.
 */
import { compareBlock, itemsBlock, pairsBlock, textBlock, type Block } from './blocks'
import type { EarlierBody, EarlierFormat } from './formats'

type EarlierBlocks = { [F in EarlierFormat]: (body: EarlierBody<F>) => Block[] }

const blocksOf: EarlierBlocks = {
	technology: (body) => [
		...textBlock('whatItIs', body.summary),
		...textBlock('analogy', body.analogy),
		...textBlock('relevance', body.relevance),
	],
	comparison: (body) => [
		...textBlock('whatItIs', body.summary),
		...compareBlock('alternatives', body.alternatives),
		...itemsBlock('tags', 'worksWith', body.worksWith),
	],
	concept: (body) => [
		...textBlock('explanation', body.explanation),
		...textBlock('analogy', body.analogy),
		...textBlock('example', body.example),
		...itemsBlock('list', 'seenIn', body.seenIn),
	],
	report: (body) => [
		...textBlock('inShort', body.summary),
		...pairsBlock('existing', body.existing),
		...pairsBlock(
			'approaches',
			body.approaches.map(({ name, tradeoff }) => ({ name, note: tradeoff })),
		),
		...itemsBlock('list', 'risks', body.risks),
		...itemsBlock('steps', 'firstSteps', body.firstSteps),
		...itemsBlock('list', 'gaps', body.gaps),
	],
	brief: (body) => textBlock('explanation', body.explanation),
}

/** The blocks of a body that passed its earlier schema. */
export function earlierCardBlocks<F extends EarlierFormat>(
	format: F,
	body: EarlierBody<F>,
): Block[] {
	return blocksOf[format](body)
}
