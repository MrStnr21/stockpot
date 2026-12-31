// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

/*
 * Opening a note from the sidebar: which clicks open it in the pane of /notes (768 and wider), where
 * the others lead, which row the arrow keys move to, and the URL that keeps the open note.
 */

import { filterParams } from '../shared/filters'

/** The parts of a click that decide where a row link opens. */
export interface RowClick {
	readonly button: number
	readonly metaKey: boolean
	readonly ctrlKey: boolean
	readonly shiftKey: boolean
	readonly altKey: boolean
}

/** A primary click without a modifier key; any other is left to the browser. */
export function isPlainClick(click: RowClick): boolean {
	const modified = click.metaKey || click.ctrlKey || click.shiftKey || click.altKey

	return click.button === 0 && !modified
}

/** A plain primary click on a wide screen opens the card beside the list; any other keeps the link's own behaviour. */
export function opensInPane(click: RowClick, isWide: boolean): boolean {
	return isWide && isPlainClick(click)
}

/**
 * Where a row leads from a page without the pane, with the list's filters kept: /notes with its pane
 * on a wide screen, the note's own page on a narrow one.
 */
export function rowHref(id: number, filters: string, isWide: boolean): string {
	return isWide ? `/notes${withNote(filters, id)}` : `/notes/${id}${filters}`
}

/** The row an arrow key moves to from row `from`, in the order the rows are drawn; `null` at the ends. */
export function nextRowId(ids: readonly number[], from: number, key: string): number | null {
	const index = ids.indexOf(from)
	const step = { ArrowDown: 1, ArrowUp: -1 }[key]

	if (index === -1 || step === undefined) {
		return null
	}

	return ids[index + step] ?? null
}

/** The list a card page was opened from, when it is not Notes: its back link returns there. */
export type NoteFrom = 'base'

/** A row's link to its note: `/notes/<id>`, with `?from=base` when the row is in Base. */
export function noteLink(id: number, from?: NoteFrom): string {
	return from === undefined ? `/notes/${id}` : `/notes/${id}?from=${from}`
}

/** The note a row link opens, from its `/notes/<id>` address; `null` for any other link. */
export function noteIdOfLink(href: string | null): number | null {
	const id = /^\/notes\/(?<id>[1-9]\d{0,14})$/u.exec(href ?? '')?.groups?.id

	return id === undefined ? null : Number(id)
}

export const noteParam = 'note'

/** The search with the open note set, or taken out for `null`; every other parameter stays. */
export function withNote(search: string, id: number | null): string {
	const params = new URLSearchParams(search)

	if (id === null) {
		params.delete(noteParam)
	} else {
		params.set(noteParam, `${id}`)
	}

	const query = params.toString()

	return query === '' ? '' : `?${query}`
}

/** A new filters search in place of the filters of the current one; every other parameter stays. */
export function withFilters(filters: string, current: string): string {
	const params = new URLSearchParams(filters)

	for (const [name, value] of new URLSearchParams(current)) {
		if (!filterParams.includes(name)) {
			params.append(name, value)
		}
	}

	const query = params.toString()

	return query === '' ? '' : `?${query}`
}

function replaceSearch(search: string) {
	const { history, location } = globalThis

	history.replaceState(history.state, '', `${location.pathname}${search}${location.hash}`)
}

/** Puts the filters' search into the page's URL; what else the URL says stays. */
export function replaceFiltersUrl(filters: string): void {
	replaceSearch(withFilters(filters, globalThis.location.search))
}

/** Puts the note open beside the list into the page's URL, next to the filters; `null` takes it out. */
export function replaceNoteUrl(id: number | null): void {
	replaceSearch(withNote(globalThis.location.search, id))
}
