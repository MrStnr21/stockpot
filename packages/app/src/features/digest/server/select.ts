// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { and, asc, eq, exists, inArray, isNotNull, isNull, ne, notExists, sql } from 'drizzle-orm'

import type { Db } from '#/server/db/client'
import { digestItems, digests } from '#/server/db/schema/digests'
import { explanations } from '#/server/db/schema/explanations'
import { notes } from '#/server/db/schema/notes'

import { expiringBefore, orderDigest, type DigestCandidate } from './order'
import { repeatPairs } from './repeats'

export interface SelectDigestInput {
	/** The local date the digest belongs to, 'YYYY-MM-DD' in `timeZone`. */
	readonly day: string
	/** Written to `first_shown_at` of newly shown notes. */
	readonly now: Date
	readonly limit: number
	readonly timeZone: string
	/** Notes whose first card was asked for with Research now. */
	readonly researchedNow: ReadonlySet<number>
}

export interface DigestSelection {
	readonly digestId: number
	readonly day: string
	/** False when the day's digest already existed and nothing was written. */
	readonly created: boolean
	/** The digest's notes in position order. */
	readonly noteIds: readonly number[]
	/** Candidates that did not fit, in the order they compete tomorrow. */
	readonly carriedOver: readonly number[]
}

export function loadCandidates(
	tx: Pick<Db, 'select' | 'selectDistinct'>,
	researchedNow: ReadonlySet<number>,
): DigestCandidate[] {
	const firstCard = tx
		.select({ id: explanations.id })
		.from(explanations)
		.where(and(eq(explanations.noteId, notes.id), eq(explanations.depth, 1)))

	const actedOn = tx
		.select({ noteId: digestItems.noteId })
		.from(digestItems)
		.where(and(eq(digestItems.noteId, notes.id), isNotNull(digestItems.action)))

	const candidates = tx
		.select({
			id: notes.id,
			isPrivate: notes.isPrivate,
			expiresAt: notes.expiresAt,
			firstShownAt: notes.firstShownAt,
			createdAt: notes.createdAt,
		})
		.from(notes)
		.where(
			and(
				isNull(notes.deletedAt),
				ne(notes.status, 'read'),
				ne(notes.status, 'archived'),
				isNull(notes.keptAt),
				exists(firstCard),
				notExists(actedOn),
			),
		)
		.all()

	if (candidates.length === 0) {
		return []
	}

	// Candidate counts can exceed SQLite's bind parameter limit even though the digest is small.
	const candidateIds = sql`(select value from json_each(${JSON.stringify(candidates.map(({ id }) => id))}))`

	const previousItems = tx
		.selectDistinct({ noteId: digestItems.noteId })
		.from(digestItems)
		.where(inArray(digestItems.noteId, candidateIds))
		.all()

	const digestedIds = new Set(previousItems.map(({ noteId }) => noteId))

	const eligible = candidates.filter(
		({ id, firstShownAt }) =>
			firstShownAt === null || !researchedNow.has(id) || digestedIds.has(id),
	)

	const byId = new Map(eligible.map(({ id, createdAt }) => [id, createdAt.getTime()]))
	const repeatIds = new Set<number>()
	const droppedIds = new Set<number>()

	for (const { repeatId, earlierId } of repeatPairs(tx, candidateIds)) {
		repeatIds.add(repeatId)
		repeatIds.add(earlierId)

		const repeatTime = byId.get(repeatId)
		const earlierTime = byId.get(earlierId)

		// A strict order leaves a candidate even when both notes were shown at the same instant.
		if (
			repeatTime !== undefined &&
			earlierTime !== undefined &&
			(earlierTime < repeatTime || (earlierTime === repeatTime && earlierId < repeatId))
		) {
			droppedIds.add(repeatId)
		}
	}

	return eligible
		.filter(({ id }) => !droppedIds.has(id))
		.map(({ id, isPrivate, expiresAt, firstShownAt, createdAt }) => ({
			noteId: id,
			isRepeat: repeatIds.has(id),
			isPrivate,
			expiresAt,
			firstShownAt,
			createdAt,
		}))
}

export function selectDigest(db: Db, input: SelectDigestInput): DigestSelection {
	const { day, limit, now, researchedNow, timeZone } = input
	const bound = expiringBefore(day, timeZone)

	return db.transaction(
		(tx) => {
			const existing = tx.select({ id: digests.id }).from(digests).where(eq(digests.day, day)).get()
			const candidates = loadCandidates(tx, researchedNow)

			if (existing !== undefined) {
				const noteIds = tx
					.select({ noteId: digestItems.noteId })
					.from(digestItems)
					.where(eq(digestItems.digestId, existing.id))
					.orderBy(asc(digestItems.position))
					.all()
					.map(({ noteId }) => noteId)

				const storedIds = new Set(noteIds)
				const remaining = candidates.filter(({ noteId }) => !storedIds.has(noteId))
				const { carriedOver } = orderDigest(remaining, { limit: 0, expiringBefore: bound })

				return {
					digestId: existing.id,
					day,
					created: false,
					noteIds,
					carriedOver: carriedOver.map(({ noteId }) => noteId),
				}
			}

			const { selected, carriedOver } = orderDigest(candidates, { limit, expiringBefore: bound })

			const { id: digestId } = tx
				.insert(digests)
				.values({ day, createdAt: now })
				.returning({ id: digests.id })
				.get()

			const noteIds = selected.map(({ noteId }) => noteId)

			if (noteIds.length > 0) {
				tx.insert(digestItems)
					.values(noteIds.map((noteId, position) => ({ digestId, noteId, position, action: null })))
					.run()
				tx.update(notes)
					.set({ firstShownAt: now, updatedAt: now })
					.where(and(inArray(notes.id, noteIds), isNull(notes.firstShownAt)))
					.run()
			}

			return {
				digestId,
				day,
				created: true,
				noteIds,
				carriedOver: carriedOver.map(({ noteId }) => noteId),
			}
		},
		{ behavior: 'immediate' },
	)
}
