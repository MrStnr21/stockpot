// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

/*
 * The rows of the notes list and the requests that fill them. A change of the filters or the search
 * starts a new generation and aborts the requests of the old. An answer applies only while its
 * generation is current and its own request was not aborted, since an abort can lose the race with a
 * body that has already arrived. Bulk answers reach late list answers through `RowPatches`.
 */
import { normalizeQuery, sameFilters, type NoteFilters } from '../shared/filters'
import type { NoteRow, NotesPage } from '../shared/types'
import { withNewestPage, withOlderRows, type ListFailure, type ListView } from './list-view'
import type { ApiResult, NotesApi } from './notes-api'
import { RowPatches, type RowPatch } from './row-patches'

/** Typing pauses this long before the list searches. */
export const queryDebounceMs = 250

export interface ListLoaderOptions {
	readonly api: Pick<NotesApi, 'listPage'>
	/** The first page as the server rendered it. */
	readonly initial: NotesPage
	readonly filters: NoteFilters
	readonly renderedAt: number
	readonly onChange: (view: ListView) => void
	readonly onFailure: (failure: ListFailure) => void
	readonly now?: () => number
}

interface ViewRequest {
	readonly kind: 'first' | 'more'
	readonly generation: number
	/** The patches' clock when it was sent. */
	readonly sentAt: number
	readonly controller: AbortController
}

export class ListLoader {
	readonly #api: Pick<NotesApi, 'listPage'>
	readonly #onChange: (view: ListView) => void
	readonly #onFailure: (failure: ListFailure) => void
	readonly #now: () => number
	readonly #inFlight = new Set<ViewRequest>()
	readonly #patches = new RowPatches()

	#view: ListView
	/** The filters and the cursor of the rows on screen, kept when a first page fails. */
	#shown: Pick<ListView, 'filters' | 'nextCursor'>
	#generation = 0
	/** The patches' clock when the latest refresh on screen was sent. */
	#refreshedAt = 0
	/** The search field as typed, applied after the pause or with the next filter change. */
	#field: string
	#timer: ReturnType<typeof setTimeout> | null = null
	#isHeld = false
	#wantsMore = false

	public constructor(options: ListLoaderOptions) {
		const { initial, filters } = options

		this.#api = options.api
		this.#onChange = options.onChange
		this.#onFailure = options.onFailure
		this.#now = options.now ?? (() => Date.now())
		this.#field = filters.q
		this.#shown = { filters, nextCursor: initial.nextCursor }
		this.#view = {
			rows: initial.notes,
			nextCursor: initial.nextCursor,
			total: initial.total,
			filters,
			isLoading: false,
			isLoadingMore: false,
			now: options.renderedAt,
		}
	}

	public get view(): ListView {
		return this.#view
	}

	/** The search field changed: the list searches after a pause in typing. */
	public typeQuery(text: string): void {
		this.#field = text
		this.#clearTimer()
		this.#timer = setTimeout(() => {
			this.#timer = null
			this.#change({})
		}, queryDebounceMs)
	}

	/** A chip, the category sheet or a clear button: applies at once, with the search typed so far. */
	public setFilters(change: Partial<NoteFilters>): void {
		if (change.q !== undefined) {
			this.#field = change.q
		}

		this.#change(change)
	}

	/** Notes changed elsewhere: the first page again with the current filters, the rows kept meanwhile. */
	public reload(): void {
		this.#clearTimer()
		this.#loadFirst({ ...this.#view.filters, q: normalizeQuery(this.#field) })
	}

	/** Notes may be new elsewhere: they join the rows on screen, and a failure changes nothing. */
	public async refresh(signal: AbortSignal): Promise<void> {
		// A first page on its way may be read already, or lost with the connection: it is sent again.
		if (this.#view.isLoading) {
			this.#loadFirst(this.#view.filters)

			return
		}

		const generation = this.#generation
		const sentAt = this.#patches.stamp()
		const newest: NoteRow[] = []
		let cursor: string | null = null
		let merged: ListView | null = null

		while (merged === null) {
			// oxlint-disable-next-line no-await-in-loop -- Each page starts where the one before it ends.
			const result = await this.#api.listPage(this.#view.filters, cursor, signal)

			if (result.kind !== 'ok' || signal.aborted || generation !== this.#generation) {
				return
			}

			newest.push(...result.value.notes)
			cursor = result.value.nextCursor

			const notes = this.#patches.merge(newest, sentAt, this.#view.filters)
			merged = withNewestPage(this.#view, { ...result.value, notes }, this.#now())
		}

		this.#refreshedAt = sentAt
		this.#shown = { filters: merged.filters, nextCursor: merged.nextCursor }
		this.#update(merged)
	}

	/** The next page, once: never while a first page or another page is on its way. */
	public loadMore(): void {
		const { nextCursor, isLoading, isLoadingMore, filters } = this.#view

		if (nextCursor === null || isLoading || isLoadingMore) {
			return
		}

		if (this.#isHeld) {
			this.#wantsMore = true

			return
		}

		this.#update({ isLoadingMore: true })
		this.#send('more', filters, nextCursor)
	}

	/** A bulk request is on its way: a page in flight is aborted and asked again on release. */
	public hold(): void {
		this.#isHeld = true

		for (const request of this.#inFlight) {
			if (request.kind === 'more') {
				request.controller.abort()
				this.#inFlight.delete(request)
				this.#wantsMore = true
				this.#update({ isLoadingMore: false })
			}
		}
	}

	public release(): void {
		this.#isHeld = false

		if (this.#wantsMore) {
			this.#wantsMore = false
			this.loadMore()
		}
	}

	/** A bulk answer: patches the loaded rows now, and every list answer sent before it later. */
	public applyPatches(patches: ReadonlyMap<number, RowPatch>): void {
		const { rows, filters } = this.#view

		this.#update({ rows: this.#patches.record(patches, rows, filters) })
	}

	/** The island is gone: no timer fires and no answer applies. */
	public stop(): void {
		this.#clearTimer()
		this.#generation += 1
		this.#abortAll()
	}

	#change(change: Partial<NoteFilters>) {
		this.#clearTimer()

		const current = this.#view.filters

		const filters: NoteFilters = {
			status: change.status === undefined ? current.status : change.status,
			categoryId: change.categoryId === undefined ? current.categoryId : change.categoryId,
			q: normalizeQuery(this.#field),
		}

		if (!sameFilters(filters, current)) {
			this.#loadFirst(filters)
		}
	}

	#loadFirst(filters: NoteFilters) {
		this.#generation += 1
		this.#abortAll()
		this.#wantsMore = false

		this.#update({ filters, nextCursor: null, isLoading: true, isLoadingMore: false })
		this.#send('first', filters, null)
	}

	#send(kind: ViewRequest['kind'], filters: NoteFilters, cursor: string | null) {
		const request: ViewRequest = {
			kind,
			generation: this.#generation,
			sentAt: this.#patches.stamp(),
			controller: new AbortController(),
		}

		this.#inFlight.add(request)
		this.#api
			.listPage(filters, cursor, request.controller.signal)
			.then((result) => {
				this.#settle(request, result)
			})
			.catch(() => null)
	}

	/** An answer applies only while its generation is current and its request was not aborted. */
	#settle(request: ViewRequest, result: ApiResult<NotesPage>) {
		if (request.generation !== this.#generation || request.controller.signal.aborted) {
			return
		}

		this.#inFlight.delete(request)

		if (result.kind === 'ok') {
			this.#show(request, result.value)

			return
		}

		// After a failed first page, the rows on screen keep the filters and the cursor they belong to.
		this.#update(
			request.kind === 'first' ? { ...this.#shown, isLoading: false } : { isLoadingMore: false },
		)
		this.#onFailure(result.kind === 'unauthorized' ? 'unauthorized' : 'failed')
	}

	#show(request: ViewRequest, { notes, nextCursor, total }: NotesPage) {
		const { rows, filters, total: shownTotal } = this.#view
		const merged = this.#patches.merge(notes, request.sentAt, filters)

		this.#shown = { filters, nextCursor }

		if (request.kind === 'more') {
			this.#update({
				rows: withOlderRows(rows, merged),
				nextCursor,
				total: request.sentAt < this.#refreshedAt ? shownTotal : total,
				isLoadingMore: false,
			})

			return
		}

		this.#patches.dropBefore(request.sentAt)
		this.#update({ rows: merged, nextCursor, total, isLoading: false, now: this.#now() })
	}

	#abortAll() {
		for (const request of this.#inFlight) {
			request.controller.abort()
		}

		this.#inFlight.clear()
	}

	#clearTimer() {
		if (this.#timer !== null) {
			clearTimeout(this.#timer)
			this.#timer = null
		}
	}

	#update(change: Partial<ListView>) {
		this.#view = { ...this.#view, ...change }
		this.#onChange(this.#view)
	}
}
