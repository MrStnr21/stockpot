// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { and, desc, eq, inArray, isNull } from 'drizzle-orm'
import * as v from 'valibot'

import type { Db } from '#/server/db/client'
import { explanations } from '#/server/db/schema/explanations'
import { categories, notes, terms, type NoteStatus } from '#/server/db/schema/notes'

import { encodeCursor, notesQuerySchema, type NotesQuery } from '../schemas'
import { noteFilters } from './list'

export interface AgentNote {
	readonly id: number
	readonly createdAt: string
	readonly status: NoteStatus
	readonly private: boolean
	readonly kept: boolean
	readonly category: { id: number; name: string } | null
	readonly term: string | null
	readonly text: string | null
	readonly url: string | null
	readonly hasContext: boolean
	readonly cardDepths: number[]
}

export interface AgentNoteQuery {
	readonly from?: Date
	readonly before?: Date
	readonly status?: NoteStatus
	readonly categoryId?: number
	readonly cursor?: string
	readonly limit?: number
}

interface AgentNotesPage {
	readonly notes: AgentNote[]
	readonly nextCursor: string | null
}

function selectAgentNoteFacts(db: Db) {
	return db
		.select({
			id: notes.id,
			createdAt: notes.createdAt,
			status: notes.status,
			private: notes.isPrivate,
			keptAt: notes.keptAt,
			category: { id: categories.id, name: categories.name },
			term: terms.term,
			text: notes.text,
			url: notes.url,
			context: notes.context,
		})
		.from(notes)
		.leftJoin(categories, eq(categories.id, notes.categoryId))
		.leftJoin(terms, eq(terms.id, notes.termId))
}

/** The list query, exported so the range and filter index choices can be tested. */
// oxlint-disable-next-line typescript/explicit-module-boundary-types -- The Drizzle query type is long; listAgentNotes runs it.
export function selectAgentNotes(
	db: Db,
	{ from, before, status, categoryId }: AgentNoteQuery,
	{ cursor, limit }: { cursor: NotesQuery['cursor']; limit: number },
) {
	return selectAgentNoteFacts(db)
		.where(noteFilters({ createdFrom: from, createdBefore: before, status, categoryId, cursor }))
		.orderBy(desc(notes.createdAt), desc(notes.id))
		.limit(limit + 1)
}

function readDepths(db: Db, ids: number[]): Map<number, number[]> {
	const depths = new Map<number, number[]>()

	if (ids.length === 0) {
		return depths
	}

	const rows = db
		.select({ noteId: explanations.noteId, depth: explanations.depth })
		.from(explanations)
		.where(inArray(explanations.noteId, ids))
		.groupBy(explanations.noteId, explanations.depth)
		.orderBy(explanations.noteId, explanations.depth)
		.all()

	for (const { noteId, depth } of rows) {
		if (noteId !== null) {
			const list = depths.get(noteId) ?? []
			list.push(depth)
			depths.set(noteId, list)
		}
	}

	return depths
}

type NoteFacts = ReturnType<ReturnType<typeof selectAgentNoteFacts>['all']>[number]

function toAgentNote(
	{ createdAt, keptAt, text, url, context, ...note }: NoteFacts,
	cardDepths: number[],
): AgentNote {
	return {
		...note,
		createdAt: createdAt.toISOString(),
		kept: keptAt !== null,
		text: note.private ? null : text,
		url: note.private ? null : url,
		hasContext: !note.private && context !== null,
		cardDepths,
	}
}

export function listAgentNotes(
	db: Db,
	query: AgentNoteQuery,
): AgentNotesPage | { readonly error: 'invalid_cursor'; readonly issues: string[] } {
	const cursor = v.safeParse(notesQuerySchema.entries.cursor, query.cursor)

	if (!cursor.success) {
		return { error: 'invalid_cursor', issues: ['cursor: Use the nextCursor of the previous page.'] }
	}

	const limit = Math.max(1, Math.min(query.limit ?? 20, 50))
	const rows = selectAgentNotes(db, query, { cursor: cursor.output, limit }).all()
	const page = rows.slice(0, limit)

	const depths = readDepths(
		db,
		page.map(({ id }) => id),
	)

	const last = page.at(-1)

	return {
		notes: page.map((row) => toAgentNote(row, depths.get(row.id) ?? [])),
		nextCursor: rows.length > limit && last !== undefined ? encodeCursor(last) : null,
	}
}

export function getAgentNote(
	db: Db,
	id: number,
): (AgentNote & { readonly context: string | null }) | undefined {
	const row = selectAgentNoteFacts(db)
		.where(and(eq(notes.id, id), isNull(notes.deletedAt)))
		.get()

	if (row === undefined) {
		return undefined
	}

	return {
		...toAgentNote(row, readDepths(db, [id]).get(id) ?? []),
		context: row.private ? null : row.context,
	}
}
