// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

/*
 * The first-level schemas as they stood through prompt version 3, before a first card became one full
 * answer. No engine is asked for them any more: they read the cards an instance already holds
 * (server/card-body.ts), so they must never change. Their descriptions went with the prompts.
 */
import * as v from 'valibot'

const text = v.string()

const texts = v.array(text)

const sense = { sense: text, aliases: texts }

const technology = v.strictObject({
	...sense,
	summary: text,
	analogy: text,
	relevance: v.nullable(text),
})

const alternative = v.strictObject({ name: text, pros: text, cons: text })

const comparison = v.strictObject({
	...sense,
	summary: text,
	alternatives: v.array(alternative),
	worksWith: texts,
})

const concept = v.strictObject({
	...sense,
	explanation: text,
	analogy: text,
	example: text,
	seenIn: texts,
})

const existing = v.strictObject({ name: text, note: text })

const approach = v.strictObject({ name: text, tradeoff: text })

const report = v.strictObject({
	...sense,
	summary: text,
	existing: v.array(existing),
	approaches: v.array(approach),
	risks: texts,
	firstSteps: texts,
	gaps: texts,
})

const brief = v.strictObject({ ...sense, explanation: text })

/** The earlier first-level body of each format that changed; a stored body has no sources or flag. */
export const earlierBodies = { technology, comparison, concept, report, brief } as const

export type EarlierFormat = keyof typeof earlierBodies

export type EarlierBody<F extends EarlierFormat> = v.InferOutput<(typeof earlierBodies)[F]>
