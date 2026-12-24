// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

/*
 * Card bodies as the database stores them: a sample card that passed its level's real schema, less
 * the `sources` and `uncertain` fields save.ts keeps in columns of their own.
 */
import { cardFactories } from '#tests/factories/cards'
import * as v from 'valibot'

import { formats, type EarlierBody, type EarlierFormat } from '#/features/research/shared/formats'
import type { FormatId } from '#/lib/format-ids'
import type { Depth, JsonValue } from '#/server/engines/contract'

/** A card body as JSON, the way the `body` column holds it. */
export type StoredBodyJson = Readonly<Record<string, JsonValue>>

const columns = new Set(['sources', 'uncertain'])

/** A stored body in `format` at `depth`; `changes` replace fields of the sample before the check. */
export function storedBody(
	format: FormatId,
	depth: Depth,
	changes: StoredBodyJson = {},
): StoredBodyJson {
	const { schema } = formats[format].levels[depth]
	const sample = { ...cardFactories[format][depth].build(), ...changes }

	// Some samples carry `uncertain` where their level has none; keep only the fields the level has.
	const card = Object.fromEntries(Object.entries(sample).filter(([key]) => key in schema.entries))
	const parsed = v.parse(schema, card)

	return Object.fromEntries(Object.entries(parsed).filter(([key]) => !columns.has(key)))
}

/** First cards as prompt version 3 and earlier wrote them, which an instance may still hold. */
export const earlierStoredBodies = {
	technology: {
		sense: 'Embedded SQL database engine',
		aliases: ['SQLite3'],
		summary: 'A SQL database engine that runs inside the application.',
		analogy: 'Like localStorage with tables, transactions and SQL, but on the server.',
		relevance: null,
	},
	comparison: {
		sense: 'Container runtime',
		aliases: [],
		summary: 'A tool that builds and runs applications in isolated containers.',
		alternatives: [
			{
				name: 'Virtual machines',
				pros: 'Starts in seconds and shares the host kernel.',
				cons: 'Weaker isolation than a separate kernel.',
			},
		],
		worksWith: ['Linux', 'Kubernetes'],
	},
	concept: {
		sense: 'Repeating an operation without changing the result',
		aliases: ['idempotent'],
		explanation: 'An operation is idempotent when doing it twice leaves things as doing it once.',
		analogy: 'Pressing a lift call button again does not call a second lift.',
		example: 'An HTTP PUT that sets a value can be retried safely.',
		seenIn: ['HTTP methods', 'job retries'],
	},
	report: {
		sense: 'A recipe scaler',
		aliases: [],
		summary: 'A web app that rescales a recipe to any number of servings.',
		existing: [{ name: 'Recipe sites', note: 'Many scale servings, but only their own recipes.' }],
		approaches: [{ name: 'Rule-based parser', tradeoff: 'Predictable, but brittle.' }],
		risks: ['Units that do not scale linearly.'],
		firstSteps: ['Collect twenty recipes.'],
		gaps: [],
	},
	brief: {
		sense: 'Unit of typographic measure',
		aliases: [],
		explanation: 'An em is a length equal to the current font size.',
	},
} satisfies { [F in EarlierFormat]: EarlierBody<F> }
