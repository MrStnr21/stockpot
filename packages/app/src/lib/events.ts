// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

/*
 * Events one island sends on `globalThis` for another on the same page, since features never import
 * each other.
 */
import * as v from 'valibot'

/**
 * A note was saved, changed or removed: a list on the page loads its first page again, and an
 * opened card looks again.
 */
export const notesChangedEvent = 'stockpot:notes-changed'

/** Announces `notesChangedEvent` from an island that does not listen to it. */
export function announceNotesChanged(): void {
	globalThis.dispatchEvent(new Event(notesChangedEvent))
}

/** Announces `notesChangedEvent` and remembers, for the length of the dispatch, that it is its own. */
export class NotesAnnouncer {
	#own = false

	public readonly announce = (): void => {
		this.#own = true

		try {
			globalThis.dispatchEvent(new Event(notesChangedEvent))
		} finally {
			this.#own = false
		}
	}

	public isOwn(): boolean {
		return this.#own
	}
}

/**
 * Calls `onChange` when another island announces `notesChangedEvent`, never for the island's own
 * announcement, which follows a change it already shows. Returns the cleanup.
 */
export function listenToOthers(announcer: NotesAnnouncer, onChange: () => void): () => void {
	function changed() {
		if (!announcer.isOwn()) {
			onChange()
		}
	}

	globalThis.addEventListener(notesChangedEvent, changed)

	return () => {
		globalThis.removeEventListener(notesChangedEvent, changed)
	}
}

/** The list opened a note beside it (768 and wider): the card pane loads that note's card. */
export const noteOpenedEvent = 'stockpot:note-opened'

const openedDetail = v.object({ id: v.pipe(v.number(), v.integer(), v.minValue(1)) })

export type NoteOpenedDetail = v.InferOutput<typeof openedDetail>

export function noteOpened(id: number): CustomEvent<NoteOpenedDetail> {
	return new CustomEvent(noteOpenedEvent, { detail: { id } })
}

/** The note id a `noteOpenedEvent` names, or `null` when its detail is not a positive integer id. */
export function openedNoteId(event: Event): number | null {
	if (!(event instanceof CustomEvent) || event.type !== noteOpenedEvent) {
		return null
	}

	const parsed = v.safeParse(openedDetail, event.detail)

	return parsed.success ? parsed.output.id : null
}

/** A category was created, changed, moved or deleted: every list of categories on the page is stale. */
export const categoriesChangedEvent = 'stockpot:categories-changed'

/** Settings are asked for by their address; the dialog's host answers by cancelling the event. */
export const settingsAskedEvent = 'stockpot:settings-asked'

const askedDetail = v.object({ href: v.string() })

/** The address a `settingsAskedEvent` names, or `null` for any other event. */
export function askedSettings(event: Event): string | null {
	if (!(event instanceof CustomEvent) || event.type !== settingsAskedEvent) {
		return null
	}

	const parsed = v.safeParse(askedDetail, event.detail)

	return parsed.success ? parsed.output.href : null
}

export function isSettingsPath(pathname: string): boolean {
	return pathname === '/settings' || pathname.startsWith('/settings/')
}

/** Leaves for an address of the app: a settings page opens in the dialog over this page, any other loads. */
export function visit(href: string): void {
	const { origin, pathname } = new URL(href, globalThis.location.href)

	const asked = new CustomEvent(settingsAskedEvent, { cancelable: true, detail: { href } })

	const isTaken =
		origin === globalThis.location.origin &&
		isSettingsPath(pathname) &&
		!globalThis.dispatchEvent(asked)

	if (!isTaken) {
		globalThis.location.assign(href)
	}
}
