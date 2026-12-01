// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { and, desc, eq, exists, inArray, isNull, lt, lte, ne, or, type SQL } from 'drizzle-orm'
import { alias } from 'drizzle-orm/sqlite-core'

import type { Db } from '#/server/db/client'
import { explanations } from '#/server/db/schema/explanations'
import { notes } from '#/server/db/schema/notes'
import { log } from '#/server/log'

export type DeeperAnswer = 'queued' | 'pending' | 'deepest' | 'no_card' | 'not_found'

export type RepeatOutcome = DeeperAnswer | 'not_repeat' | 'failed'

export interface RepeatSignal {
	readonly noteId: number
	readonly earlierId: number | null
	readonly outcome: RepeatOutcome
}

export interface RepeatSignalDependencies {
	readonly db: Db
	/** Queues the next level of a note's card for tonight's batch. */
	readonly deeper: (noteId: number) => Promise<DeeperAnswer>
}

export interface RepeatPair {
	readonly repeatId: number
	readonly earlierId: number
}

const earlier = alias(notes, 'earlier')

const readWithoutShowingTime = and(
	isNull(earlier.firstShownAt),
	eq(earlier.status, 'read'),
	lt(earlier.createdAt, notes.createdAt),
)

const matchesEarlier = and(
	eq(earlier.termId, notes.termId),
	ne(earlier.id, notes.id),
	isNull(earlier.deletedAt),
	or(lte(earlier.firstShownAt, notes.createdAt), readWithoutShowingTime),
)

/** Live repeat/earlier pairs where either side is in `noteIds` (a SQL list). */
export function repeatPairs(tx: Pick<Db, 'select'>, noteIds: SQL): RepeatPair[] {
	const containsCandidate = or(inArray(notes.id, noteIds), inArray(earlier.id, noteIds))

	return tx
		.select({ repeatId: notes.id, earlierId: earlier.id })
		.from(notes)
		.innerJoin(earlier, matchesEarlier)
		.where(and(isNull(notes.deletedAt), containsCandidate))
		.all()
}

export async function signalRepeat(
	{ db, deeper }: RepeatSignalDependencies,
	noteId: number,
): Promise<RepeatSignal> {
	let earlierId: number | null = null

	try {
		const firstCard = db
			.select({ id: explanations.id })
			.from(explanations)
			.where(and(eq(explanations.noteId, earlier.id), eq(explanations.depth, 1)))

		const target = db
			.select({ id: earlier.id })
			.from(notes)
			.innerJoin(earlier, matchesEarlier)
			.where(and(eq(notes.id, noteId), isNull(notes.deletedAt)))
			.orderBy(desc(exists(firstCard)), desc(earlier.createdAt), desc(earlier.id))
			.limit(1)
			.get()

		if (target === undefined) {
			return { noteId, earlierId, outcome: 'not_repeat' }
		}

		earlierId = target.id
		const outcome = await deeper(earlierId)
		log.info('Signalled a repeat', { noteId, earlierId, outcome })

		return { noteId, earlierId, outcome }
	} catch {
		log.warn('Could not queue the next level for a repeat', { noteId, earlierId })

		return { noteId, earlierId, outcome: 'failed' }
	}
}
