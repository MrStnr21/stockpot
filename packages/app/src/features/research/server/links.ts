// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { needsSources } from '#/lib/format-ids'
import type { LinkOutcome } from '#/server/links/open-link'

import type { Source } from '../shared/formats'

/** An option a card names, with the page that shows it is current. */
interface Option {
	readonly source: string | null
}

interface CardWithSources {
	readonly sources: readonly Source[]
	readonly uncertain: boolean
	readonly alternatives?: readonly Option[]
	readonly existing?: readonly Option[]
}

type CheckedCard<T extends CardWithSources> = {
	[K in keyof T]: K extends 'sources'
		? T['sources'][number][]
		: K extends 'uncertain'
			? boolean
			: T[K]
}

interface CheckSourcesOptions {
	/** The card's format id: it decides whether a card that cites nothing is uncertain. */
	readonly format: string
	readonly open: (url: string, signal: AbortSignal) => Promise<LinkOutcome>
	readonly signal: AbortSignal
}

function isGroundingRedirect(address: string): boolean {
	const url = URL.parse(address)

	return (
		url?.protocol === 'https:' &&
		url.hostname === 'vertexaisearch.cloud.google.com' &&
		url.pathname.startsWith('/grounding-api-redirect/')
	)
}

/** The options, where one whose page did not open reads as not checked. */
function withOpenPages(options: readonly Option[], opened: ReadonlySet<string>): Option[] {
	return options.map((option) =>
		option.source !== null && !opened.has(option.source) ? { ...option, source: null } : option,
	)
}

export function checkSources<T extends CardWithSources>(
	card: T,
	options: CheckSourcesOptions,
): Promise<CheckedCard<T>>
export async function checkSources(
	card: CardWithSources,
	{ format, open, signal }: CheckSourcesOptions,
): Promise<CardWithSources> {
	signal.throwIfAborted()

	const unique = new Map<string, Source>()

	for (const source of card.sources) {
		if (!unique.has(source.url)) {
			unique.set(source.url, source)
		}
	}

	const optionPages = [...(card.alternatives ?? []), ...(card.existing ?? [])].flatMap(
		({ source }) => (source === null ? [] : [source]),
	)

	const pages = new Set([...unique.keys(), ...optionPages])

	const checked = await Promise.all(
		Array.from(pages, async (url) => {
			// The search grounding terms leave opening these redirects to the owner.
			if (isGroundingRedirect(url)) {
				return url
			}

			const outcome = await open(url, signal)

			return outcome.kind === 'open' ? url : null
		}),
	)

	signal.throwIfAborted()

	const opened = new Set(checked.filter((url) => url !== null))
	const sources = [...unique.values()].filter(({ url }) => opened.has(url))

	// Sources that were cited and did not open always count; citing none counts only where it is asked for.
	const isSourceExpected = needsSources(format) || card.sources.length > 0
	const uncertain = card.uncertain || (isSourceExpected && sources.length === 0)

	// Only a format that has the field gets it back: a card's body holds its schema's fields and no other.
	if (card.alternatives !== undefined) {
		return {
			...card,
			alternatives: withOpenPages(card.alternatives, opened),
			sources,
			uncertain,
		}
	}

	if (card.existing !== undefined) {
		return { ...card, existing: withOpenPages(card.existing, opened), sources, uncertain }
	}

	return { ...card, sources, uncertain }
}
