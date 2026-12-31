// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

/*
 * Settings over the page they were opened from. A link to a settings page fetches that page and shows
 * its frame in a modal dialog, so the page behind keeps its card, scroll and filters. Every page shown
 * is a history entry: back walks through them, and closing goes back to the page behind. A settings
 * address loaded directly draws the same frame, with no page to go back to.
 */
import { isPlainClick } from '#/lib/clicks'
import {
	askedSettings,
	categoriesChangedEvent,
	isSettingsPath,
	settingsAskedEvent,
} from '#/lib/events'

import { currentEntry, leaveSettings, pushEntry } from './settings-entry'
import {
	fetchSettings,
	focusFrame,
	frameSelector,
	renameIds,
	showFrame,
	stopRemovedIslands,
} from './settings-frame-swap'

export interface SettingsDialogOptions {
	/** Asks whether to leave what is unsaved; the answer "leave" calls `leave`. */
	readonly ask: (leave: () => void) => void
	/** The frame the question was about is gone. */
	readonly dismiss: () => void
}

export class SettingsDialog {
	readonly #ask: SettingsDialogOptions['ask']
	readonly #dismiss: SettingsDialogOptions['dismiss']
	readonly #listening = new AbortController()
	/** The document was loaded at a settings address, so it has no page behind the dialog. */
	readonly #isPage = isSettingsPath(location.pathname)
	readonly #title = document.title

	#dialog: HTMLDialogElement | null = null
	/** The address of the section on screen; the page's own runs ahead of it while one loads. */
	#shown: string | null = null
	#requests = 0
	#categoriesChanged = false

	public constructor({ ask, dismiss }: SettingsDialogOptions) {
		this.#ask = ask
		this.#dismiss = dismiss

		const { signal } = this.#listening

		document.addEventListener('click', this.#follow, { signal })
		globalThis.addEventListener('popstate', this.#travelled, { signal })
		globalThis.addEventListener(settingsAskedEvent, this.#asked, { signal })
		globalThis.addEventListener(
			categoriesChangedEvent,
			() => {
				this.#categoriesChanged = true
			},
			{ signal },
		)

		if (this.#isPage) {
			const frame = document.querySelector<HTMLDialogElement>(frameSelector)

			if (frame !== null) {
				// The server draws it open, for a page without scripts; only `showModal` makes it modal.
				frame.removeAttribute('open')
				this.#present(frame)
				this.#shown = location.href
			}
		}
	}

	public destroy(): void {
		this.#listening.abort()
	}

	/** Asks first when the frame holds something unsaved. */
	#leaving(leave: () => void) {
		const unsaved = this.#dialog?.querySelector('[data-unsaved]') ?? null

		if (unsaved === null) {
			leave()
		} else {
			this.#ask(leave)
		}
	}

	/** Asks if it has to, then closes. */
	readonly #close = () => {
		this.#leaving(leaveSettings)
	}

	readonly #follow = (event: MouseEvent) => {
		const target = event.target instanceof Element ? event.target : null
		const link = target?.closest('a') ?? null

		if (link === null || event.defaultPrevented || !isPlainClick(event)) {
			return
		}

		if (link.matches('[data-settings-close]')) {
			event.preventDefault()
			this.#close()
		} else if (
			link.origin === location.origin &&
			isSettingsPath(link.pathname) &&
			link.target === '' &&
			!link.hasAttribute('download')
		) {
			event.preventDefault()
			this.#leaving(() => {
				this.#open(link.href).catch(() => null)
			})
		}
	}

	/** An island is done with its page and names the next one. */
	readonly #asked = (event: Event) => {
		const href = askedSettings(event)

		if (href !== null) {
			event.preventDefault()
			this.#open(new URL(href, location.href).href).catch(() => null)
		}
	}

	readonly #travelled = () => {
		if (isSettingsPath(location.pathname)) {
			this.#load(location.href).catch(() => null)
		} else if (this.#isPage) {
			// The page behind belongs to a document that a reload has replaced.
			location.reload()
		} else {
			this.#hide()
		}
	}

	async #open(href: string) {
		if (this.#dialog !== null && href === location.href) {
			await this.#stay(href)

			return
		}

		const { depth, behind } =
			this.#dialog === null ? { depth: 0, behind: location.href } : currentEntry()

		await this.#load(href, () => {
			pushEntry({ depth: depth + 1, behind }, href)
		})
	}

	/** The address stays: nothing to do but to finish what is on its way to it, or drop what is not. */
	async #stay(href: string) {
		if (this.#shown !== href) {
			await this.#load(href)

			return
		}

		// Not fetched again: it could miss a change that is still being saved.
		this.#requests += 1
		this.#dialog?.removeAttribute('aria-busy')
	}

	/** Fetches a settings page and shows its frame, unless another was asked for or the page moved on. */
	async #load(href: string, ready: () => void = () => null) {
		this.#requests += 1

		const request = this.#requests
		const { pathname } = location

		this.#dialog?.setAttribute('aria-busy', 'true')

		const page = await fetchSettings(href)

		if (request !== this.#requests || pathname !== location.pathname) {
			return
		}

		const frame = page?.querySelector<HTMLDialogElement>(frameSelector) ?? null

		if (page === null || frame === null) {
			// Signed out, or out of reach: the browser shows what is there.
			location.assign(href)

			return
		}

		ready()
		renameIds(frame)
		this.#show(document.adoptNode(frame))
		document.title = page.title
		this.#shown = href
	}

	#show(frame: HTMLDialogElement) {
		const dialog = this.#dialog

		if (dialog === null) {
			frame.removeAttribute('open')
			document.body.append(frame)
			this.#present(frame)

			return
		}

		const wasInNav = document.activeElement?.closest('nav') !== null

		this.#dismiss()
		dialog.removeAttribute('aria-busy')
		dialog.replaceChildren(...frame.childNodes)
		stopRemovedIslands()
		focusFrame(dialog, wasInNav)
	}

	#present(dialog: HTMLDialogElement) {
		this.#dialog = dialog
		showFrame(dialog, {
			signal: this.#listening.signal,
			isCurrent: () => this.#dialog === dialog,
			close: this.#close,
		})
		focusFrame(dialog, true)
	}

	#hide() {
		const dialog = this.#dialog

		// Nothing to hide after a drawer closes, whose link may be loading settings already.
		if (dialog === null) {
			return
		}

		this.#requests += 1
		this.#dialog = null
		this.#shown = null
		this.#dismiss()
		dialog.close()
		dialog.remove()
		stopRemovedIslands()
		document.title = this.#title

		// The page behind was drawn with the old names, colors and choices.
		if (this.#categoriesChanged) {
			location.reload()
		}
	}
}
