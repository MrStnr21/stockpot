// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

/*
 * When the sidebar asks for its notes again because one may have been saved outside the app, as from
 * the iPhone Shortcut: the page is shown or focused again, the connection is back, or the drawer
 * opens. Nothing is sent while the page is hidden, and nothing on a timer.
 */

/** One return to the app sends several events (shown, focused, page show): they share a request. */
export const returnPauseMs = 100

export interface ReturnPage {
	readonly document: Pick<Document, 'addEventListener' | 'visibilityState'>
	readonly window: Pick<Window, 'addEventListener'>
}

export interface ReturnActions {
	/** Looks for new notes; aborted once the page is hidden. */
	readonly refresh: (signal: AbortSignal) => Promise<void>
	/** The browser kept the whole page, which may be long out of date: the list loads again. */
	readonly reload: () => void
}

export interface ReturnRefresh {
	/** Asks for a refresh soon. */
	readonly ask: () => void
	readonly stop: () => void
}

export function refreshOnReturn(page: ReturnPage, actions: ReturnActions): ReturnRefresh {
	const events = new AbortController()
	const options = { signal: events.signal }

	let timer: ReturnType<typeof setTimeout> | null = null
	let inFlight: AbortController | null = null
	let isAskedAgain = false
	let wantsReload = false

	function cancel() {
		if (timer !== null) {
			clearTimeout(timer)
			timer = null
		}

		inFlight?.abort()
		inFlight = null
		isAskedAgain = false
	}

	async function run() {
		const request = new AbortController()

		inFlight = request

		try {
			await actions.refresh(request.signal)
		} finally {
			if (inFlight === request) {
				inFlight = null

				if (isAskedAgain) {
					isAskedAgain = false
					ask()
				}
			}
		}
	}

	function ask() {
		if (page.document.visibilityState !== 'visible') {
			return
		}

		// A note may have been saved after the server read its answer: one more look, however many ask.
		if (inFlight !== null) {
			isAskedAgain = true

			return
		}

		timer ??= setTimeout(() => {
			timer = null

			if (wantsReload) {
				wantsReload = false
				actions.reload()
			} else {
				run().catch(() => null)
			}
		}, returnPauseMs)
	}

	function onVisibilityChange() {
		if (page.document.visibilityState === 'visible') {
			ask()
		} else {
			cancel()
		}
	}

	function onPageShow(event: PageTransitionEvent) {
		if (event.persisted) {
			wantsReload = true
			ask()
		}
	}

	// A request sent before the connection dropped may never end.
	function onOnline() {
		cancel()
		ask()
	}

	page.document.addEventListener('visibilitychange', onVisibilityChange, options)
	page.window.addEventListener('focus', ask, options)
	page.window.addEventListener('pageshow', onPageShow, options)
	page.window.addEventListener('online', onOnline, options)

	return {
		ask,
		stop: () => {
			events.abort()
			cancel()
		},
	}
}
