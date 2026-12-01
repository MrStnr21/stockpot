// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { and, inArray, isNull } from 'drizzle-orm'

import type { Db } from '#/server/db/client'
import { notes } from '#/server/db/schema/notes'

/*
 * What the morning push says about the day's digest. It is the shape `digestMessage` takes, declared
 * here because features never import each other; the private flag travels with each term so the
 * message, not this module, decides what a lock screen shows.
 */
export interface DigestNotice {
	readonly notes: readonly { readonly term: string; readonly isPrivate: boolean }[]
	readonly minutes: number
}

/*
 * The notice for the selected notes, in digest order. A note deleted between the selection and the
 * push is left out of the count and the minutes; `minutesOf` is null for a note with no card.
 */
export function digestNotice(
	db: Db,
	noteIds: readonly number[],
	minutesOf: (noteId: number) => number | null,
): DigestNotice {
	if (noteIds.length === 0) {
		return { notes: [], minutes: 0 }
	}

	const rows = db
		.select({ id: notes.id, term: notes.text, isPrivate: notes.isPrivate })
		.from(notes)
		.where(and(inArray(notes.id, noteIds), isNull(notes.deletedAt)))
		.all()

	const byId = new Map(rows.map(({ id, term, isPrivate }) => [id, { term, isPrivate }]))
	const included: DigestNotice['notes'][number][] = []
	let minutes = 0

	for (const id of noteIds) {
		const note = byId.get(id)

		if (note !== undefined) {
			included.push(note)
			minutes += minutesOf(id) ?? 0
		}
	}

	return { notes: included, minutes }
}
