// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { cardLayout, type CardPanel, type CardPart } from '#/features/research/client/card-panel'
import type { CardView, LevelView } from '#/features/research/shared/card-view'

/** What the card shows for a level: its first panel, or the further part of that depth, if any. */
export function partAt(view: CardView, depth: LevelView['depth']): CardPanel | CardPart | null {
	const { panel, parts } = cardLayout(view)

	return [panel, ...parts].find((part) => part.depth === depth) ?? null
}
