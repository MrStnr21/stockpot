// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

/*
 * What an engine that cannot search may not claim (docs/engines.md, "Links"). The prompt asks it to
 * name no pages, but a model may still write an address from memory, and a real one would pass the link
 * check and read as a page somebody opened. So the engine clears them itself before validation.
 */
import * as v from 'valibot'

import type { JsonValue } from './contract'

const list = v.array(v.custom<JsonValue>(() => true))

const object = v.record(
	v.string(),
	v.custom<JsonValue>(() => true),
)

/** The answer with every `sources` list empty and every `source` null, at any depth. */
export function withoutPages(answer: JsonValue): JsonValue {
	if (v.is(list, answer)) {
		return answer.map((item) => withoutPages(item))
	}

	if (!v.is(object, answer)) {
		return answer
	}

	return Object.fromEntries(
		Object.entries(answer).map(([key, value]) => {
			if (key === 'sources') {
				return [key, []]
			}

			return [key, key === 'source' ? null : withoutPages(value)]
		}),
	)
}
