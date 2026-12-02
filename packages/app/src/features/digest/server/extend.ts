// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { and, desc, eq, inArray, isNull } from 'drizzle-orm'

import type { Db } from '#/server/db/client'
import { digestItems } from '#/server/db/schema/digests'
import { notes } from '#/server/db/schema/notes'
import { HttpError } from '#/server/http'

import { expiringBefore } from './order'
import { currentDigest, remainingCandidates } from './today'

interface ExtendInput {
	readonly digestId: number
	readonly now: Date
	readonly limit: number
	readonly researchedNow: ReadonlySet<number>
	readonly timeZone: string
}

export function extendDigest(db: Db, input: ExtendInput): { added: number } {
	const { digestId, now, timeZone, limit, researchedNow } = input

	return db.transaction(
		(tx) => {
			const digest = currentDigest(tx, input)

			if (digest?.id !== digestId) {
				throw new HttpError(409, {
					code: 'not_current',
					message: 'This is no longer the current digest.',
				})
			}

			const stored = tx
				.select({ noteId: digestItems.noteId, position: digestItems.position })
				.from(digestItems)
				.where(eq(digestItems.digestId, digestId))
				.orderBy(desc(digestItems.position))
				.all()

			const storedIds = new Set(stored.map(({ noteId }) => noteId))
			const bound = expiringBefore(digest.day, timeZone)
			const remaining = remainingCandidates(tx, researchedNow, { storedIds, bound })
			const addedIds = remaining.slice(0, limit).map(({ noteId }) => noteId)

			if (addedIds.length === 0) {
				return { added: 0 }
			}

			const firstPosition = (stored.at(0)?.position ?? -1) + 1

			tx.insert(digestItems)
				.values(
					addedIds.map((noteId, index) => ({
						digestId,
						noteId,
						position: firstPosition + index,
						action: null,
					})),
				)
				.run()

			tx.update(notes)
				.set({ firstShownAt: now, updatedAt: now })
				.where(and(inArray(notes.id, addedIds), isNull(notes.firstShownAt)))
				.run()

			return { added: addedIds.length }
		},
		{ behavior: 'immediate' },
	)
}
