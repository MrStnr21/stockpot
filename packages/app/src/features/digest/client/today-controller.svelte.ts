// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import type { TodayAction, TodayItem, TodayView } from '../shared/today'
import type { TodayApi, TodayResult } from './today-api'
import { mountToday, redirectToSignIn, type TodayBrowser } from './today-lifecycle'
import {
	applyPending,
	doneRows,
	markViewOpened,
	progressOf,
	reconcileView,
	replaceItem,
	trackViewRead,
	type PendingChange,
	type TodayChange,
	type TodayState,
	type ViewChanges,
} from './today-model'

export class TodayController {
	readonly #api: TodayApi
	readonly #signIn: () => void
	#base: TodayView
	#pending: ReadonlyMap<number, PendingChange> = $state.raw(new Map())
	#order: readonly number[] = $state.raw([])
	#tray: number | null = $state(null)
	#toast: TodayState['toast'] = $state.raw(null)
	#offline = $state(false)
	#refreshing: (ViewChanges & { readonly abort: AbortController }) | null = null
	#extending: ViewChanges | null = $state.raw(null)

	readonly #view = $derived.by(() => applyPending(this.#base, this.#pending))
	readonly #openItems = $derived(this.#view.items.filter(({ action }) => action === null))
	public readonly state: TodayState = $derived({
		view: this.#view,
		progress: progressOf(this.#view.items),
		openItems: this.#openItems,
		doneItems: doneRows(this.#view.items, this.#order),
		offline: this.#offline,
		addingMore: this.#extending !== null,
		toast: this.#toast,
		openTrayId: this.#tray,
	})

	public constructor(initial: TodayView, api: TodayApi, signIn = redirectToSignIn) {
		this.#api = api
		this.#signIn = signIn
		this.#base = $state.raw(initial)
	}

	public isBusy(noteId: number): boolean {
		return this.#pending.has(noteId)
	}

	public openTray(noteId: number): void {
		if (
			!this.#offline &&
			!this.isBusy(noteId) &&
			this.#openItems.some(({ card }) => card.noteId === noteId)
		) {
			this.#tray = noteId
		}
	}

	public closeTray(): void {
		this.#tray = null
	}

	public dismissToast(): void {
		this.#toast = null
	}

	public async act(noteId: number, action: TodayAction): Promise<void> {
		return this.#change(noteId, action)
	}

	public async undo(noteId: number): Promise<void> {
		return this.#change(noteId, 'undo')
	}

	public mount(browser?: TodayBrowser): () => void {
		return mountToday(browser ?? { document, window: globalThis, navigator }, {
			view: () => this.#base,
			offline: (offline) => {
				this.#offline = offline

				if (offline) {
					this.closeTray()
					this.#stopRefresh()
				}
			},
			refresh: async () => this.refresh(),
			opened: this.#api.opened,
			signIn: this.#signIn,
			onOpened: (id) => {
				this.#base = markViewOpened(this.#base, id)
			},
			destroy: this.#stopRefresh.bind(this),
		})
	}

	#stopRefresh(): void {
		this.#refreshing?.abort.abort()
		this.#refreshing = null
	}

	public async refresh(): Promise<boolean> {
		this.#stopRefresh()

		const abort = new AbortController()
		const request = { ...trackViewRead(this.#base.digest?.id), abort }
		this.#refreshing = request
		const result = await this.#api.today(abort.signal)

		if (abort.signal.aborted) {
			return false
		}

		this.#refreshing = null

		if (result.kind === 'ok') {
			this.#acceptView(result.value, request)
		} else if (result.kind === 'unauthorized') {
			this.#signIn()
		}

		return result.kind === 'ok'
	}

	public async more(): Promise<void> {
		const { digest, tomorrow } = this.#base

		if (this.#offline || this.#extending !== null || digest === null || tomorrow.count === 0) {
			return
		}

		const request = trackViewRead(digest.id)
		this.#extending = request
		const result = await this.#api.more(digest.id)
		this.#extending = null

		if (result.kind === 'unauthorized') {
			this.#signIn()
		} else if (this.#base.digest?.id === digest.id) {
			if (result.kind === 'ok') {
				this.#stopRefresh()
				this.#acceptView(result.value, request)
			} else if (result.kind === 'conflict' || result.kind === 'missing') {
				await this.refresh()
			} else {
				this.#toast = { kind: 'moreFailed' }
			}
		}
	}

	#acceptView(view: TodayView, request: ViewChanges): void {
		if (view.digest?.id !== this.#base.digest?.id) {
			this.#order = []
			this.closeTray()
		}

		this.#base = reconcileView(this.#base, view, request)

		if (this.#tray !== null && !this.#openItems.some(({ card }) => card.noteId === this.#tray)) {
			this.closeTray()
		}
	}

	async #change(noteId: number, change: TodayChange): Promise<void> {
		const { digest } = this.#base
		const item = this.#base.items.find(({ card }) => card.noteId === noteId)
		const action = change === 'undo' ? (item?.action ?? null) : change

		if (
			this.#offline ||
			digest === null ||
			item === undefined ||
			action === null ||
			this.isBusy(noteId) ||
			(change === 'undo' ? item.actedBy !== 'today' : item.action !== null)
		) {
			return
		}

		this.closeTray()
		const pending = { digestId: digest.id, item, change }

		this.#pending = new Map([...this.#pending, [noteId, pending]])

		if (change !== 'undo') {
			this.#order = [...this.#order.filter((id) => id !== noteId), noteId]
		}

		const result =
			change === 'undo'
				? await this.#api.undo(digest.id, noteId, action)
				: await this.#api.act(digest.id, noteId, action)

		const current = new Map(this.#pending)
		current.delete(noteId)
		this.#pending = current

		await this.#settle(pending, result)
	}

	async #settle(
		{ digestId, item, change }: PendingChange,
		result: TodayResult<TodayItem>,
	): Promise<void> {
		const { noteId } = item.card

		if (result.kind === 'unauthorized') {
			this.#signIn()

			return
		}

		if (this.#base.digest?.id !== digestId) {
			return
		}

		if (result.kind === 'ok' ? result.value.action === null : change !== 'undo') {
			this.#order = this.#order.filter((id) => id !== noteId)
		}

		if (result.kind === 'ok' || result.kind === 'missing') {
			const saved = result.kind === 'ok' ? result.value : null

			this.#base = replaceItem(this.#base, noteId, saved)

			for (const request of [this.#refreshing, this.#extending]) {
				if (request?.digestId === digestId) {
					request.changes.set(noteId, saved)
				}
			}
		}

		if (result.kind === 'conflict') {
			await this.refresh()
		} else if (result.kind !== 'ok') {
			this.#toast = {
				kind: result.kind === 'unavailable' && change !== 'deeper' ? 'failed' : result.kind,
			}
		}
	}
}
