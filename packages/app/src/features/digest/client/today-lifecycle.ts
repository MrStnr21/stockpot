// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import type { TodayView } from '../shared/today'
import type { TodayApi } from './today-api'

export function redirectToSignIn(): void {
	globalThis.location.assign('/signin')
}

export interface TodayBrowser {
	readonly document: Pick<Document, 'addEventListener' | 'visibilityState'> & {
		readonly documentElement: Pick<HTMLElement, 'dataset'>
	}
	readonly window: Pick<Window, 'addEventListener'>
	readonly navigator: Pick<Navigator, 'onLine'>
}

interface TodayLifecycle {
	readonly view: () => TodayView
	readonly offline: (offline: boolean) => void
	readonly refresh: () => Promise<void>
	readonly opened: TodayApi['opened']
	readonly onOpened: (digestId: number) => void
	readonly signIn: () => void
	readonly destroy: () => void
}

export function mountToday(browser: TodayBrowser, lifecycle: TodayLifecycle): () => void {
	const { document: page, window: windowEvents } = browser
	const events = new AbortController()
	const options = { signal: events.signal }

	function offlineAttribute() {
		return page.documentElement.dataset.connection === 'offline'
	}

	const storedCopy = offlineAttribute()
	let attempts = 0
	let canOpen = !storedCopy
	let openingDigest: number | null = null

	function syncOffline(): boolean {
		const offline = !browser.navigator.onLine || offlineAttribute()

		lifecycle.offline(offline)

		return offline
	}

	async function markOpened() {
		const { digest, items } = lifecycle.view()

		if (
			!canOpen ||
			attempts >= 2 ||
			digest === null ||
			digest.isOpened ||
			items.length === 0 ||
			(openingDigest !== null && openingDigest !== digest.id)
		) {
			return
		}

		attempts += 1
		canOpen = false
		openingDigest = digest.id
		const result = await lifecycle.opened(digest.id)

		if (result.kind === 'ok') {
			lifecycle.onOpened(digest.id)
		} else if (result.kind === 'unauthorized') {
			lifecycle.signIn()
		}

		canOpen = result.kind === 'failed' || result.kind === 'unavailable'
	}

	function visible() {
		return page.visibilityState === 'visible'
	}

	function onVisibilityChange() {
		if (!syncOffline() && visible()) {
			markOpened().catch(() => null)
			lifecycle.refresh().catch(() => null)
		}
	}

	function onPageShow(event: PageTransitionEvent) {
		if (event.persisted && !syncOffline()) {
			lifecycle.refresh().catch(() => null)
		}
	}

	function onConnectionChange() {
		syncOffline()
	}

	page.addEventListener('visibilitychange', onVisibilityChange, options)
	windowEvents.addEventListener('pageshow', onPageShow, options)
	windowEvents.addEventListener('online', onConnectionChange, options)
	windowEvents.addEventListener('offline', onConnectionChange, options)

	if (!syncOffline() && visible()) {
		markOpened().catch(() => null)
	}

	return () => {
		events.abort()
		lifecycle.destroy()
	}
}
