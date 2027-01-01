// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

/*
 * The pages an answer may name (docs/engines.md, "Links"). The prompt sets the rule, but a model may
 * still write an address from memory, and a real one would pass the link check and read as a page
 * somebody opened. So an engine that knows which pages it saw clears the others before validation.
 */
import * as v from 'valibot'

import type { JsonValue } from './contract'

/** A page the engine saw during the call, which a card may cite. */
export interface SeenPage {
	readonly uri: string
	/** Opened, not only found by a search: only this shows that an option was checked. */
	readonly isOpened: boolean
}

const list = v.array(v.custom<JsonValue>(() => true))

const object = v.record(
	v.string(),
	v.custom<JsonValue>(() => true),
)

const cited = v.looseObject({ url: v.string() })

/** The address as `URL` writes it, without its fragment or a closing slash. */
function pageKey(address: string): string {
	const url = URL.parse(address)

	if (url === null) {
		return address
	}

	url.hash = ''

	return url.href.replace(/\/$/u, '')
}

function keysOf(pages: readonly SeenPage[]): ReadonlySet<string> {
	return new Set(pages.map(({ uri }) => pageKey(uri)))
}

const flagged = v.looseObject({ sources: v.array(v.unknown()), uncertain: v.boolean() })

/** Whether the card cited pages and none is left, which a card that cited nothing must not look like. */
function lostEverySource(before: JsonValue, after: JsonValue): boolean {
	return (
		v.is(flagged, before) &&
		v.is(flagged, after) &&
		before.sources.length > 0 &&
		after.sources.length === 0
	)
}

/**
 * The answer with each `sources` list cut to `pages` and each `source` that was not opened null. A card
 * left without any page it cited is marked `uncertain`.
 */
export function withSeenPages(answer: JsonValue, pages: readonly SeenPage[]): JsonValue {
	const seen = keysOf(pages)
	const opened = keysOf(pages.filter(({ isOpened }) => isOpened))

	function clean(value: JsonValue): JsonValue {
		if (v.is(list, value)) {
			return value.map((item) => clean(item))
		}

		if (!v.is(object, value)) {
			return value
		}

		const cleaned = Object.fromEntries(
			Object.entries(value).map(([key, field]) => {
				if (key === 'sources' && v.is(list, field)) {
					return [key, field.filter((item) => v.is(cited, item) && seen.has(pageKey(item.url)))]
				}

				if (key === 'source' && v.is(v.string(), field)) {
					return [key, opened.has(pageKey(field)) ? field : null]
				}

				return [key, clean(field)]
			}),
		)

		return lostEverySource(value, cleaned) ? { ...cleaned, uncertain: true } : cleaned
	}

	return clean(answer)
}

/** The answer of an engine that cannot search: no sources, and every option unchecked. */
export function withoutPages(answer: JsonValue): JsonValue {
	return withSeenPages(answer, [])
}
