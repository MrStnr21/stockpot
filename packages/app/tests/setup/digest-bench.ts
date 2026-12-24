// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import type { TodayDependencies } from '#/features/digest/server/today'
import { readCardView } from '#/features/research/server/card-view'
import type { Db } from '#/server/db/client'

export function benchCardReader(db: Db, now: Date): TodayDependencies['cardOf'] {
	return (noteId) => {
		const view = readCardView(db, { get: () => null }, { noteId, now })

		if (view?.levels[0].card?.blocks === undefined || view.levels[0].card.blocks === null) {
			return null
		}

		return {
			noteId,
			title: view.note.text,
			isPrivate: view.note.isPrivate,
			category: view.category,
			flag: null,
			block: null,
			canGoDeeper: view.levelSet === 'word',
			sense: view.sense,
			minutes: view.readingMinutes ?? 1,
		}
	}
}
