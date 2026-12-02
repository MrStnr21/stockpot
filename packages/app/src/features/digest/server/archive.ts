// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { and, eq, exists, inArray, isNotNull, isNull, ne, notExists, or, sql } from 'drizzle-orm'

import type { Db } from '#/server/db/client'
import { digestItems, digests } from '#/server/db/schema/digests'
import { explanations } from '#/server/db/schema/explanations'
import { notes } from '#/server/db/schema/notes'

export const unreadDays = 7

export const unseenDays = 14

export interface ArchiveInput {
	/** The run's local date, 'YYYY-MM-DD' in `timeZone`. */
	readonly day: string
	readonly timeZone: string
	/** Notes with a queued or running research or deeper job. */
	readonly held: () => ReadonlySet<number>
}

export interface ArchiveResult {
	readonly unread: number
	readonly unseen: number
	readonly deadlines: number
}

export function deadlineOf(
	{
		firstShownAt,
		lastActivityAt,
	}: { readonly firstShownAt: Date | null; readonly lastActivityAt: Date },
	timeZone: string,
): Date {
	const day = Temporal.Instant.fromEpochMilliseconds(lastActivityAt.getTime())
		.toZonedDateTimeISO(timeZone)
		.toPlainDate()

	const days = firstShownAt === null ? unseenDays : unreadDays

	return new Date(day.add({ days }).toZonedDateTime({ timeZone }).epochMilliseconds)
}

function groupNote<Deadline extends number | null>(
	groups: Map<Deadline, number[]>,
	deadline: Deadline,
	id: number,
) {
	const group = groups.get(deadline)

	if (group === undefined) {
		groups.set(deadline, [id])
	} else {
		group.push(id)
	}
}

function noteIds(ids: readonly number[]) {
	return inArray(notes.id, sql`(select value from json_each(${JSON.stringify(ids)}))`)
}

function writeChanges(
	tx: Pick<Db, 'update'>,
	{
		pool,
		clear,
		archives,
		changes,
	}: {
		readonly pool: ReturnType<typeof and>
		readonly clear: ReturnType<typeof and>
		readonly archives: ReadonlyMap<number, number[]>
		readonly changes: ReadonlyMap<number | null, number[]>
	},
): number {
	for (const [deadline, ids] of archives) {
		tx.update(notes)
			.set({ status: 'archived', expiresAt: new Date(deadline) })
			.where(and(pool, noteIds(ids)))
			.run()
	}

	// Deadline maintenance is not note activity.
	const updatedAt = sql`${notes.updatedAt}`
	let deadlines = 0

	for (const [deadline, ids] of changes) {
		deadlines += tx
			.update(notes)
			.set({ expiresAt: deadline === null ? null : new Date(deadline), updatedAt })
			.where(noteIds(ids))
			.run().changes
	}

	return deadlines + tx.update(notes).set({ expiresAt: null, updatedAt }).where(clear).run().changes
}

export function archiveByTtl(db: Db, { day, timeZone, held }: ArchiveInput): ArchiveResult {
	const cutoff = Temporal.PlainDate.from(day).toZonedDateTime({ timeZone }).epochMilliseconds

	return db.transaction(
		(tx) => {
			const heldIds = held()

			const actedOn = tx
				.select({ noteId: digestItems.noteId })
				.from(digestItems)
				.where(and(eq(digestItems.noteId, notes.id), isNotNull(digestItems.action)))

			const inToday = tx
				.select({ noteId: digestItems.noteId })
				.from(digestItems)
				.innerJoin(digests, eq(digests.id, digestItems.digestId))
				.where(and(eq(digestItems.noteId, notes.id), eq(digests.day, day)))

			const newestCard = tx
				.select({ createdAt: sql`max(${explanations.createdAt})` })
				.from(explanations)
				.where(eq(explanations.noteId, notes.id))

			const live = and(isNull(notes.deletedAt), ne(notes.status, 'archived'))
			const pool = and(live, ne(notes.status, 'read'), isNull(notes.keptAt), notExists(actedOn))

			const candidates = tx
				.select({
					id: notes.id,
					status: notes.status,
					createdAt: notes.createdAt,
					updatedAt: notes.updatedAt,
					firstShownAt: notes.firstShownAt,
					expiresAt: notes.expiresAt,
					newestCardAt: sql<number | bigint | null>`(${newestCard})`,
					inToday: exists(inToday).mapWith(Boolean),
				})
				.from(notes)
				.where(pool)
				.all()

			const archives = new Map<number, number[]>()
			const changes = new Map<number | null, number[]>()
			let unread = 0
			let unseen = 0

			for (const note of candidates) {
				const isHeld =
					note.status === 'queued' || note.status === 'researching' || heldIds.has(note.id)

				const previous = note.expiresAt?.getTime() ?? null

				if (isHeld) {
					if (previous !== null) {
						groupNote(changes, null, note.id)
					}

					continue
				}

				const lastActivityAt = new Date(
					Math.max(
						note.createdAt.getTime(),
						note.updatedAt.getTime(),
						note.firstShownAt?.getTime() ?? -Infinity,
						Number(note.newestCardAt ?? -Infinity),
					),
				)

				const expiresAt = deadlineOf(
					{ firstShownAt: note.firstShownAt, lastActivityAt },
					timeZone,
				).getTime()

				if (expiresAt <= cutoff && !note.inToday) {
					groupNote(archives, expiresAt, note.id)

					if (note.firstShownAt === null) {
						unseen += 1
					} else {
						unread += 1
					}
				} else if (previous !== expiresAt) {
					groupNote(changes, expiresAt, note.id)
				}
			}

			const outsidePool = or(eq(notes.status, 'read'), isNotNull(notes.keptAt), exists(actedOn))
			const clear = and(live, isNotNull(notes.expiresAt), outsidePool)
			const deadlines = writeChanges(tx, { pool, clear, archives, changes })

			return { unread, unseen, deadlines }
		},
		{ behavior: 'immediate' },
	)
}
