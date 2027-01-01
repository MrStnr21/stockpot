// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

/* What the notes list shows, the empty state it calls for, and how newer notes join it. */
import type { NoteFilters } from '../shared/filters'
import type { NoteRow, NotesPage } from '../shared/types'

export interface ListView {
	readonly rows: readonly NoteRow[]
	/** The next page's cursor; none after the last page, or while a first page loads. */
	readonly nextCursor: string | null
	/** Only with a search: how many notes match. */
	readonly total: number | null
	/** The filters the list shows, or is loading. */
	readonly filters: NoteFilters
	/** A first page is on its way: the old rows stay meanwhile. */
	readonly isLoading: boolean
	readonly isLoadingMore: boolean
	/** The time the rows' day groups are judged against: when their first page arrived. */
	readonly now: number
}

export type ListFailure = 'failed' | 'unauthorized'

/** Which empty state the list shows, if any. */
export type EmptyKind = 'instance' | 'search' | 'filters'

/** The empty state for a settled view, or null while it has rows or a first page is on its way. */
export function emptyKind(view: ListView, total: number): EmptyKind | null {
	if (view.rows.length > 0 || view.isLoading) {
		return null
	}

	if (view.filters.q !== '') {
		return 'search'
	}

	const isFiltered = view.filters.status !== null || view.filters.categoryId !== null

	return isFiltered && total > 0 ? 'filters' : 'instance'
}

/** The server's order, newest first: creation time, then id. Both dates are ISO strings in UTC. */
function isOlder(row: NoteRow, than: NoteRow) {
	return row.createdAt === than.createdAt ? row.id < than.id : row.createdAt < than.createdAt
}

/**
 * The view with its first page, asked for again, in place of the rows it covers; the older rows
 * loaded past it stay, with their cursor. `null` when notes may be missing between the two: more
 * new ones than `page` holds.
 */
export function withNewestPage(view: ListView, page: NotesPage, now: number): ListView | null {
	const { notes, nextCursor, total } = page
	const last = notes.at(-1)

	const older =
		nextCursor === null || last === undefined ? [] : view.rows.filter((row) => isOlder(row, last))

	if (older.length === 0) {
		return { ...view, rows: notes, nextCursor, total, now }
	}

	const fresh = new Set(notes.map(({ id }) => id))

	return view.rows.some(({ id }) => fresh.has(id))
		? { ...view, rows: [...notes, ...older], total, now }
		: null
}

/** The rows with the next page's after them, without the ones already shown. */
export function withOlderRows(rows: readonly NoteRow[], page: readonly NoteRow[]): NoteRow[] {
	const shown = new Set(rows.map(({ id }) => id))

	return [...rows, ...page.filter(({ id }) => !shown.has(id))]
}
