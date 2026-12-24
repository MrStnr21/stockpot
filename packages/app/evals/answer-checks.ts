// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

/*
 * The automatic checks of what a first card owes the reader beyond its shape (evals/rubric.md): a short
 * opening, and current options with a page each. They complete the checks in checks.ts.
 */
import type { JsonValue } from '#/server/engines/contract'

import { countSentences, fail, pass, sharedCardFields, type CheckResult } from './checks'

/** The formats that share the full answer, whose `summary` is two or three sentences. */
const answerFormats = new Set(['technology', 'comparison', 'concept'])

const longestSummary = 3

/** The summary of a full answer stays an opening: three sentences at most. */
export function checkSummary(
	format: string,
	card: JsonValue,
	language: string,
): CheckResult | null {
	const { summary } = sharedCardFields(card)

	if (!answerFormats.has(format) || summary === undefined) {
		return null
	}

	const sentences = countSentences(summary, language)

	return sentences <= longestSummary ? pass('summary') : fail('summary', `${sentences} sentences`)
}

/**
 * A first card names at least two options, each with the page that shows it is current, or says why
 * there are none. Whether the page was opened and the option matters is for a person to judge. A card
 * without any page is an engine's that cannot search, and says so: not verifiable.
 */
export function checkAlternatives(format: string, card: JsonValue): CheckResult | null {
	const fields = sharedCardFields(card)
	const named = fields.alternatives ?? fields.existing

	if (named === undefined) {
		return null
	}

	if (named.length === 0) {
		const reason = fields.noAlternatives ?? fields.noExisting ?? null

		// A brief is about anything, a person or a place included, so it owes no sentence.
		if (format === 'brief') {
			return null
		}

		return reason === null ? fail('alternatives', 'none, without a reason') : pass('alternatives')
	}

	const unchecked = named.filter(({ source }) => source === null).length

	if (unchecked === named.length && fields.sources.length === 0) {
		return { check: 'alternatives', passed: null, detail: 'not checked by the engine' }
	}

	if (unchecked > 0) {
		return fail('alternatives', `${unchecked} without a page`)
	}

	return named.length >= 2 ? pass('alternatives') : fail('alternatives', 'only one')
}
