// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import * as v from 'valibot'

import type { JsonValue } from '#/server/engines/contract'

import type { Source } from '../shared/formats'

const cardText = v.string()

/*
 * A citation by position, with the space before it: one number between words (" [2] "), or one or more
 * where a phrase ends (" [2, 6]."). An index such as `items[1].price` or a range in mid-sentence stays.
 */
const sourceNumbers =
	/\s+\[[1-9]\d?\](?=\s)|\s*\[[1-9]\d?(?:\s*[,–-]\s*[1-9]\d?)*\](?=$|\s*\[|[.,;:!?)»]+(?:\s|$))/gu

/**
 * The card without the numbers an engine cites its sources by. The list is shown without numbers, and
 * the link check drops dead and repeated links, after which a number would point at another page.
 */
export function withoutSourceNumbers<T extends { readonly sources: readonly Source[] }>(
	card: T,
): T {
	const { sources, ...rest } = card

	const cleaned: unknown = JSON.parse(JSON.stringify(rest), (key, value: JsonValue) =>
		// An option's address stays as it is. So does a text that was only a number: no format allows an empty one.
		key !== 'source' && v.is(cardText, value)
			? value.replaceAll(sourceNumbers, '').trim() || value
			: value,
	)

	// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- SAFETY: a card is plain JSON, and only the text inside its strings changed.
	return { ...(cleaned as Omit<T, 'sources'>), sources } as T
}
