// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { cardView, levelCard, levels, type CardViewChanges } from '#tests/factories/card-views'

import { cardMarkdown } from '#/features/research/client/card-markdown'
import { cardLayout } from '#/features/research/client/card-panel'
import type { ScreenContext } from '#/features/research/client/card-screen'
import type { Block } from '#/features/research/shared/blocks'
import type { LevelCard } from '#/features/research/shared/card-view'
import { cardEn } from '#/lib/i18n/card-en'

export const context: ScreenContext = {
	strings: cardEn,
	locale: 'en',
	timeZone: 'UTC',
	batchTime: '06:30',
}

export const source = { title: 'Docs', url: 'https://example.com/docs' }

export function markdownOf(view: ReturnType<typeof cardView>, screen = context): string | null {
	return cardMarkdown(view, cardLayout(view), screen)
}

/** The Markdown of a card titled Term with these blocks and, unless given, no sources. */
export function answer(
	blocks: Block[] | null,
	card: Partial<LevelCard> = {},
	changes: CardViewChanges = {},
): string | null {
	const written = levelCard('technology', 1, { blocks, sources: [], ...card })

	const view = cardView('technology', {
		levels: levels({ card: written }),
		...changes,
		note: { text: 'Term', status: 'ready', ...changes.note },
	})

	return markdownOf(view)
}

export const anyBlocks: Block[] = [{ kind: 'note', heading: 'inShort', text: 'x' }]
