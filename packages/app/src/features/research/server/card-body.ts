// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

/*
 * Reads a stored card body back. A body is the engine's answer without `sources` and `uncertain`
 * (save.ts, depth-save.ts), so it is checked against its level's schema without those two fields.
 * A first card from before prompt version 4 fits its earlier schema instead and reads as it always did.
 * Rows written by hand may fit neither; they read as `null`, never a throw.
 */
import * as v from 'valibot'

import type { Block } from '#/features/research/shared/blocks'
import { earlierCardBlocks } from '#/features/research/shared/blocks-earlier'
import { cardBlocks, type CardBody } from '#/features/research/shared/blocks-levels'
import { earlierBodies, formats, type EarlierFormat } from '#/features/research/shared/formats'
import type { FormatId } from '#/lib/format-ids'
import type { explanations } from '#/server/db/schema/explanations'
import type { Depth, JsonValue } from '#/server/engines/contract'

const stored = new Set(['sources', 'uncertain'])

const schemas = new Map<string, v.GenericSchema>()

/** The level's schema without the fields a stored body leaves out, built once per format and depth. */
function bodySchema(format: FormatId, depth: Depth): v.GenericSchema {
	const key = `${format}:${depth}`
	const known = schemas.get(key)

	if (known !== undefined) {
		return known
	}

	const { entries } = formats[format].levels[depth].schema

	const schema = v.strictObject(
		Object.fromEntries(Object.entries(entries).filter(([name]) => !stored.has(name))),
	)

	schemas.set(key, schema)

	return schema
}

/** A stored card: its body as the database holds it. */
export type StoredCard = Pick<typeof explanations.$inferSelect, 'body'>

const blockText = v.string()

/*
 * The blocks with `\"` in their texts as a plain quote: an engine can escape a quote twice in its JSON,
 * which leaves the backslash in the stored text. Code may need it, and an option's address stays as it is.
 */
function withPlainQuotes(blocks: Block[]): Block[] {
	return blocks.map((block) => {
		if (block.kind === 'code') {
			return block
		}

		const cleaned: unknown = JSON.parse(JSON.stringify(block), (key, value: JsonValue) =>
			key !== 'source' && v.is(blockText, value) ? value.replaceAll(String.raw`\"`, '"') : value,
		)

		// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- SAFETY: a block is plain JSON, and only the text inside its strings changed.
		return cleaned as Block
	})
}

function readEarlierBody(format: EarlierFormat, card: StoredCard): Block[] | null {
	const parsed = v.safeParse(earlierBodies[format], card.body)

	return parsed.success ? withPlainQuotes(earlierCardBlocks(format, parsed.output)) : null
}

/** The blocks of a stored card read as `format` at `depth`, or `null` when its body does not fit. */
export function readCardBody(format: FormatId, depth: Depth, card: StoredCard): Block[] | null {
	const parsed = v.safeParse(bodySchema(format, depth), card.body)

	if (!parsed.success) {
		return depth === 1 && format !== 'vocabulary' ? readEarlierBody(format, card) : null
	}

	// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- SAFETY: the body passed this format and depth's own schema, less the two fields a stored body omits.
	const body = parsed.output as CardBody<typeof format, typeof depth>

	return withPlainQuotes(cardBlocks(format, depth, body))
}
