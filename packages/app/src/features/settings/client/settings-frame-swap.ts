// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

/*
 * The settings frame in the page: fetched, given ids of its own, shown as a modal dialog and focused.
 * Its islands start as they do on a page load.
 */
import { partHeader, settingsPart } from '#/lib/settings-part'

export const frameSelector = 'dialog[data-settings]'

const idAttributes = ['id', 'for', 'name', 'aria-labelledby', 'aria-describedby', 'aria-controls']

/** An id as the server writes it, the island's number and the component's: `s3-s1` or `s3-s1-token`. */
const serverId = /^s\d+-s\d/u

const prefix = 'settings-'

/** A settings page with its frame alone; `null` when the server is out of reach or sends it elsewhere. */
export async function fetchSettings(href: string): Promise<Document | null> {
	try {
		const response = await fetch(href, {
			cache: 'no-store',
			headers: { [partHeader]: settingsPart },
		})

		return response.redirected
			? null
			: new DOMParser().parseFromString(await response.text(), 'text/html')
	} catch {
		return null
	}
}

function rename(value: string) {
	return value
		.split(' ')
		.map((id) => (serverId.test(id) ? `${prefix}${id}` : id))
		.join(' ')
}

/**
 * The ids Svelte wrote on the server count from the start of each page, so a fetched frame gets others:
 * a label in it could name a field of the page behind the dialog.
 */
export function renameIds(frame: Element): void {
	for (const element of frame.querySelectorAll('*')) {
		for (const name of idAttributes) {
			const value = element.getAttribute(name)

			if (value !== null) {
				element.setAttribute(name, rename(value))
			}
		}
	}

	// Svelte reads a component's id from a comment, `<!--$s3-s1-->`, when it starts the island.
	const comments = frame.ownerDocument.createNodeIterator(frame, NodeFilter.SHOW_COMMENT)

	for (let node = comments.nextNode(); node !== null; node = comments.nextNode()) {
		const text = node.nodeValue ?? ''

		if (text.startsWith('$')) {
			node.nodeValue = `$${rename(text.slice(1))}`
		}
	}
}

/** Tells the islands of a removed frame that they are gone, as Astro does after it swaps a page. */
export function stopRemovedIslands(): void {
	document.dispatchEvent(new Event('astro:after-swap'))
}

export interface FrameOptions {
	readonly signal: AbortSignal
	/** Whether the dialog should still be open. */
	readonly isCurrent: () => boolean
	/** Escape, or a press beside the dialog. */
	readonly close: () => void
}

/** Makes the dialog modal. It never closes by itself: `close` decides, since the history entry leads. */
export function showFrame(
	dialog: HTMLDialogElement,
	{ signal, isCurrent, close }: FrameOptions,
): void {
	let beganBeside = false

	dialog.addEventListener(
		'cancel',
		(event) => {
			event.preventDefault()
			close()
		},
		{ signal },
	)
	dialog.addEventListener(
		'close',
		() => {
			// A browser may close a dialog on a second Escape without a `cancel` to prevent.
			if (isCurrent() && !dialog.open) {
				dialog.showModal()
				close()
			}
		},
		{ signal },
	)
	dialog.addEventListener(
		'pointerdown',
		(event) => {
			beganBeside = event.target === dialog
		},
		{ signal },
	)
	dialog.addEventListener(
		'click',
		(event) => {
			if (beganBeside && event.target === dialog) {
				close()
			}

			beganBeside = false
		},
		{ signal },
	)
	dialog.showModal()
}

function firstVisible(dialog: HTMLElement, selectors: readonly string[]): HTMLElement | null {
	for (const selector of selectors) {
		for (const element of dialog.querySelectorAll<HTMLElement>(selector)) {
			if (element.checkVisibility()) {
				return element
			}
		}
	}

	return null
}

/** The open section in the list where it is drawn; else the heading, which says where one is. */
export function focusFrame(dialog: HTMLDialogElement, prefersNav: boolean): void {
	const others = ['h1', '[data-settings-close]']
	const selectors = prefersNav ? ['nav [aria-current="page"]', ...others] : others
	const target = firstVisible(dialog, selectors)

	if (target?.matches('h1') === true) {
		target.tabIndex = -1
	}

	target?.focus()
}
