// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

/* The list's small ties to the page: the end of the list in view, the search field's limit, Escape. */

/** How far ahead of the list's end the next page starts loading. */
export const nearEndMargin = '400px'

export interface Observer<Target> {
	observe: (target: Target) => void
	disconnect: () => void
}

export type ObserverFactory<Target> = (
	callback: (entries: readonly Pick<IntersectionObserverEntry, 'isIntersecting'>[]) => void,
	options: IntersectionObserverInit,
) => Observer<Target>

function viewportObserver(
	...[callback, options]: Parameters<ObserverFactory<Element>>
): Observer<Element> {
	return new IntersectionObserver(callback, options)
}

/** `nearEnd` over any observer, so a spec can stand in for the browser's. */
export function nearEndWith<Target>(
	createObserver: ObserverFactory<Target>,
	onNear: () => void,
): (element: Target) => () => void {
	return (element) => {
		const observer = createObserver(
			(entries) => {
				if (entries.some(({ isIntersecting }) => isIntersecting)) {
					onNear()
				}
			},
			{ root: null, rootMargin: nearEndMargin },
		)

		observer.observe(element)

		return () => {
			observer.disconnect()
		}
	}
}

/**
 * Calls `onNear` while the element comes within 400 px of the viewport. Attach it again when the
 * rows change, so a list still short of the viewport's end keeps loading.
 */
export function nearEnd(onNear: () => void): (element: Element) => () => void {
	return nearEndWith(viewportObserver, onNear)
}

/** What `limitInput` touches: the text fields inside an element. */
export interface InputHost {
	querySelectorAll: (selector: 'input') => Iterable<{ maxLength: number }>
}

/** Caps the text fields inside an element, such as the kit's search field, at `max` characters. */
export function limitInput(max: number): (element: InputHost) => void {
	return (element) => {
		for (const input of element.querySelectorAll('input')) {
			input.maxLength = max
		}
	}
}

/**
 * Keeps a scrolled list where it is while its rows change: call it before the change, and what it
 * returns after. The first row in view that is still there goes back to its place, found by its note:
 * a row that moved to another day is drawn anew. Safari has no scroll anchoring of its own, so the
 * list turns the browser's off.
 */
export function holdPlace(list: HTMLElement): () => void {
	// On a low screen the whole sidebar scrolls instead of the list.
	const scroller = [list, list.closest('aside')].find(
		(element) => element !== null && element.scrollTop > 0,
	)

	if (!scroller) {
		return () => {
			// At the top, new rows push the others down.
		}
	}

	const edge = scroller.getBoundingClientRect().top

	const places = [...list.querySelectorAll<HTMLElement>('li[data-note]')].flatMap((row) => {
		const { top, bottom } = row.getBoundingClientRect()

		return bottom > edge ? [{ note: row.dataset.note, top }] : []
	})

	return () => {
		for (const { note, top } of places) {
			const row = list.querySelector(`li[data-note="${note}"]`)

			if (row !== null) {
				scroller.scrollTop += row.getBoundingClientRect().top - top

				return
			}
		}
	}
}

/** Escape ends select mode, unless a sheet is open: then it closes the sheet only. */
export function endsSelection(
	event: Pick<KeyboardEvent, 'key' | 'defaultPrevented'>,
	isSelecting: boolean,
	isDialogOpen: boolean,
): boolean {
	return event.key === 'Escape' && !event.defaultPrevented && isSelecting && !isDialogOpen
}

/** The arrow keys on a row's link in a list: the focus moves to the next or the previous row's link. */
export function stepRows(event: KeyboardEvent & { readonly currentTarget: HTMLElement }): void {
	const step = { ArrowDown: 1, ArrowUp: -1 }[event.key]
	const link = event.target instanceof Element ? event.target.closest('a') : null

	if (step === undefined || link === null) {
		return
	}

	const links = [...event.currentTarget.querySelectorAll<HTMLAnchorElement>('li a')]
	const index = links.indexOf(link)
	const next = index === -1 ? undefined : links[index + step]

	if (next !== undefined) {
		event.preventDefault()
		next.focus()
	}
}
