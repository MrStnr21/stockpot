// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { and, eq, isNull } from 'drizzle-orm'
import * as v from 'valibot'

import { hasDeeperLevels } from '#/lib/format-ids'
import type { Db } from '#/server/db/client'
import { explanations } from '#/server/db/schema/explanations'
import { notes, type NoteStatus } from '#/server/db/schema/notes'
import type { Priority } from '#/server/jobs/queue'

import type { DeeperPayload } from './depth'
import { activeDeeperJobs } from './pending'

const deeperBody = v.strictObject({
	now: v.optional(v.boolean(), false),
	redo: v.optional(v.picklist([2, 3])),
})

/** The body of `POST /api/notes/:id/deeper`: `{}` waits for tonight's batch, `{ now: true }` runs at once. */
export const deeperSchema = v.pipe(
	deeperBody,
	v.check(
		({ now, redo }) => redo === undefined || now,
		'A rewrite runs at once: send "now": true.',
	),
)

/*
 * What a request for a deeper level did: `queued` a job, found one `pending` already, found no level
 * left to write (`deepest`), or found the note has no card to go deeper from or does not exist.
 */
export type DeeperOutcome = 'queued' | 'pending' | 'deepest' | 'no_card' | 'not_found'

export interface DeeperResult {
	readonly id: number
	readonly outcome: DeeperOutcome
	/** The level asked for, or 3 when it is written already; null for a card that has only one level. */
	readonly depth: 2 | 3 | null
}

export type RedoOutcome = 'queued' | 'pending' | 'done' | 'no_draft' | 'not_found'

export interface RedoResult {
	readonly id: number
	readonly outcome: RedoOutcome
	readonly depth: 2 | 3
}

export interface DeeperQueueDependencies {
	readonly db: Db
	readonly enqueue: (payload: DeeperPayload, priority: Priority) => void
}

function unarchive(db: Db, noteId: number, status: NoteStatus): void {
	// Research is the owner's way back from the archive when the note has a card to read.
	if (status === 'archived') {
		db.update(notes)
			.set({ status: 'ready' })
			.where(and(eq(notes.id, noteId), eq(notes.status, 'archived')))
			.run()
	}
}

/*
 * Asks for the next level of a word's card: one more than the deepest level written, a draft
 * included, so a request never skips a level. Every other card is one whole answer (WEB-10), so a
 * request for more of it, as an open older page may still send, changes nothing. At most one `now` and one `batch` job are active per
 * note and level, whoever asks: a `now` request while only a batch job waits adds a `now` job, and
 * the batch job then finds the level written and skips. Reading and enqueueing happen with no await
 * in between, so no other request can add a job for the same level meanwhile.
 */
export function requestDeeper(
	{ db, enqueue }: DeeperQueueDependencies,
	noteId: number,
	{ now }: { now: boolean },
): DeeperResult {
	const note = db
		.select({ status: notes.status })
		.from(notes)
		.where(and(eq(notes.id, noteId), isNull(notes.deletedAt)))
		.get()

	if (note === undefined) {
		return { id: noteId, outcome: 'not_found', depth: null }
	}

	const written = db
		.select({ depth: explanations.depth, format: explanations.format })
		.from(explanations)
		.where(eq(explanations.noteId, noteId))
		.all()

	const first = written.find(({ depth }) => depth === 1)

	if (first === undefined) {
		return { id: noteId, outcome: 'no_card', depth: null }
	}

	if (!hasDeeperLevels(first.format)) {
		return { id: noteId, outcome: 'deepest', depth: null }
	}

	unarchive(db, noteId, note.status)

	const deepest = Math.max(...written.map(({ depth }) => depth))

	if (deepest >= 3) {
		return { id: noteId, outcome: 'deepest', depth: 3 }
	}

	const depth = deepest === 1 ? 2 : 3

	const covering = activeDeeperJobs(db).filter(
		(job) => job.noteId === noteId && job.depth === depth && (!now || job.now === true),
	)

	if (covering.length > 0) {
		return { id: noteId, outcome: 'pending', depth }
	}

	enqueue(now ? { noteId, depth, now: true } : { noteId, depth }, now ? 'now' : 'batch')

	return { id: noteId, outcome: 'queued', depth }
}

/**
 * Asks to rewrite a draft at once. The server accepts any draft, regardless of the last rewrite's
 * outcome. It checks and queues synchronously, adding a job only when none is active for the note
 * and level.
 */
export function requestRedo(
	{ db, enqueue }: DeeperQueueDependencies,
	noteId: number,
	depth: 2 | 3,
): RedoResult {
	const note = db
		.select({ status: notes.status })
		.from(notes)
		.where(and(eq(notes.id, noteId), isNull(notes.deletedAt)))
		.get()

	if (note === undefined) {
		return { id: noteId, outcome: 'not_found', depth }
	}

	const written = db
		.select({ isDraft: explanations.isDraft })
		.from(explanations)
		.where(and(eq(explanations.noteId, noteId), eq(explanations.depth, depth)))
		.all()

	if (written.length === 0) {
		return { id: noteId, outcome: 'no_draft', depth }
	}

	unarchive(db, noteId, note.status)

	if (written.some(({ isDraft }) => !isDraft)) {
		return { id: noteId, outcome: 'done', depth }
	}

	if (activeDeeperJobs(db).some((job) => job.noteId === noteId && job.depth === depth)) {
		return { id: noteId, outcome: 'pending', depth }
	}

	enqueue({ noteId, depth, now: true }, 'now')

	return { id: noteId, outcome: 'queued', depth }
}
