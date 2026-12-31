// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

/*
 * The sidebar as a drawer, below 64rem. An open drawer is a history entry of its own, so the back
 * button and the back gesture close it and leave the page behind as it was.
 */

import * as v from 'valibot'

const drawerEntry = v.object({ drawer: v.literal(true) })

/** The part of `history` the drawer uses. */
export type DrawerHistory = Pick<History, 'back' | 'pushState' | 'state'>

export interface DrawerOptions {
	readonly history?: DrawerHistory
	/** Whether the sidebar stays on the page, so there is no drawer. */
	readonly isPinned?: () => boolean
	/** The drawer closed: the entry behind it is current again. */
	readonly onClosed: () => void
}

function pinned() {
	return globalThis.matchMedia('(min-width: 64rem)').matches
}

export class Drawer {
	public isOpen = $state(false)

	readonly #history: DrawerHistory
	readonly #isPinned: () => boolean
	readonly #onClosed: () => void

	public constructor(options: DrawerOptions) {
		this.#history = options.history ?? globalThis.history
		this.#isPinned = options.isPinned ?? pinned
		this.#onClosed = options.onClosed
	}

	public open(): void {
		if (this.isOpen || this.#isPinned()) {
			return
		}

		this.#history.pushState({ drawer: true }, '')
		this.isOpen = true
	}

	/** Goes back to the entry behind the drawer; `follow` then closes it. */
	public close(): void {
		if (this.isOpen) {
			this.#history.back()
		}
	}

	/**
	 * Draws what the current history entry says: after back or forward, a reload, and a return to a
	 * page the browser kept.
	 */
	public follow(): void {
		const shouldOpen = v.is(drawerEntry, this.#history.state) && !this.#isPinned()

		if (shouldOpen === this.isOpen) {
			return
		}

		this.isOpen = shouldOpen

		if (!shouldOpen) {
			this.#onClosed()
		}
	}

	/** The window grew or shrank past the point where the sidebar stays on the page. */
	public resized(): void {
		if (this.#isPinned()) {
			this.close()
		} else {
			this.follow()
		}
	}
}
