// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { drainMicrotasks } from 'bun:jsc'
import { afterEach, beforeEach, describe, expect, it, jest } from 'bun:test'
import { listedNoteFactory, notesPageFactory } from '#tests/factories/listed-notes'
import { NotesHarness } from '#tests/setup/notes-controller'

import { noFilters } from '../shared/filters'
import type { NoteRow } from '../shared/types'

const notesPath = '/api/notes'

const countsPath = '/api/notes/counts'

const failure = { error: { code: 'internal', message: 'x' } }

function ids(rows: readonly NoteRow[]) {
	return rows.map(({ id }) => id)
}

describe('NotesController.refresh', () => {
	let harness: NotesHarness
	let request: AbortController
	/** Newest first: the first two were captured outside the app, after the page was rendered. */
	let notes: NoteRow[]
	let shown: NoteRow[]

	function refresh() {
		harness.controller.refresh(request.signal).catch(() => null)
		drainMicrotasks()
	}

	function start(nextCursor: string | null = 'after-shown') {
		harness = new NotesHarness({ initial: notesPageFactory.build({ notes: shown, nextCursor }) })
	}

	beforeEach(() => {
		jest.useFakeTimers()
		request = new AbortController()
		notes = listedNoteFactory.buildList(8)
		shown = notes.slice(2)
		start()
	})

	afterEach(() => {
		harness.controller.destroy()
		jest.useRealTimers()
	})

	it('adds the new notes above the pages already loaded and keeps their cursor', () => {
		refresh()

		expect(harness.controller.view).toMatchObject({ isLoading: false, nextCursor: 'after-shown' })

		harness.requests
			.last(notesPath)
			.answer(notesPageFactory.build({ notes: notes.slice(0, 4), nextCursor: 'after-4' }))
		harness.requests
			.last(countsPath)
			.answer({ counts: [{ categoryId: 1, status: 'new', count: 8 }] })

		expect(ids(harness.controller.view.rows)).toEqual(ids(notes))
		expect(harness.controller.view.nextCursor).toBe('after-shown')
		expect(harness.controller.facets.total).toBe(8)
	})

	it('drops a note the first page no longer has', () => {
		refresh()
		harness.requests
			.last(notesPath)
			.answer(
				notesPageFactory.build({ notes: [notes[2], notes[4], notes[5]], nextCursor: 'after-6' }),
			)

		expect(ids(harness.controller.view.rows)).toEqual(ids([notes[2], ...notes.slice(4)]))
	})

	it('reads on to the rows on screen when more notes are new than a page holds', () => {
		refresh()
		harness.requests
			.last(notesPath)
			.answer(notesPageFactory.build({ notes: notes.slice(0, 2), nextCursor: 'after-2' }))

		expect(harness.controller.view.rows).toEqual(shown)
		expect(harness.requests.last(notesPath).url).toBe(`${notesPath}?cursor=after-2`)

		harness.requests
			.last(notesPath)
			.answer(notesPageFactory.build({ notes: notes.slice(2, 4), nextCursor: 'after-4' }))

		expect(harness.controller.view).toMatchObject({ rows: notes, nextCursor: 'after-shown' })
		expect(harness.requests.to(notesPath)).toHaveLength(2)
	})

	it('keeps the newer total of a search when a page sent before it arrives late', () => {
		harness = new NotesHarness({
			initial: notesPageFactory.build({ notes: shown, nextCursor: 'after-shown', total: 20 }),
			filters: { ...noFilters, q: 'kafka' },
		})
		harness.controller.loadMore()
		refresh()
		harness.requests
			.last(notesPath)
			.answer(notesPageFactory.build({ notes, nextCursor: 'after-8', total: 22 }))
		harness.requests.call(0).answer(notesPageFactory.build({ nextCursor: 'later', total: 20 }))

		expect(harness.controller.view.total).toBe(22)

		harness.controller.loadMore()
		harness.requests.last(notesPath).answer(notesPageFactory.build({ total: 21 }))

		expect(harness.controller.view.total).toBe(21)
	})

	it('keeps the filters, a search being typed and the selection', () => {
		const filters = { ...noFilters, status: 'new' } as const

		harness = new NotesHarness({
			initial: notesPageFactory.build({ notes: shown }),
			filters,
		})
		harness.select(shown[1].id)
		harness.controller.typeQuery('kaf')
		refresh()
		harness.requests.last(notesPath).answer(notesPageFactory.build({ notes }))

		expect(harness.requests.last(notesPath).url).toBe(`${notesPath}?status=new`)
		expect(harness.controller).toMatchObject({
			query: 'kaf',
			view: { rows: notes, filters },
			selection: { isActive: true, ids: [shown[1].id] },
		})
		expect(harness.urls).toEqual([])
	})

	it('lets a filter chosen meanwhile win', () => {
		refresh()
		harness.controller.setStatus('read')
		harness.requests.call(0).answer(notesPageFactory.build({ notes }))

		expect(harness.controller.view).toMatchObject({ rows: shown, isLoading: true })
	})

	it('does not undo a bulk action answered meanwhile', () => {
		refresh()
		harness.select(shown[0].id)
		harness.controller.run({ kind: 'archive' }).catch(() => null)
		harness.requests.last(notesPath).answer({
			results: [
				{ id: shown[0].id, outcome: 'changed', note: { status: 'archived', categoryId: 1 } },
			],
		})
		harness.requests.call(0).answer(notesPageFactory.build({ notes }))

		expect(harness.controller.view.rows[2]).toEqual({ ...shown[0], status: 'archived' })
	})

	it('sends a load on its way again: it may be read too early, or never end', () => {
		harness.controller.notesChanged()
		refresh()

		expect(harness.requests.calls.map(({ signal }) => signal?.aborted)).toEqual([
			true,
			true,
			false,
			false,
		])

		harness.requests
			.last(countsPath)
			.answer({ counts: [{ categoryId: 1, status: 'new', count: 8 }] })
		harness.requests.last(notesPath).answer(notesPageFactory.build({ notes }))

		expect(harness.controller.view).toMatchObject({ rows: notes, isLoading: false })
		expect(harness.controller.facets.total).toBe(8)
	})

	it.each([
		['a server error', 503],
		['a lost session', 401],
	])('changes and says nothing after %s, and the next one works', (_name, status) => {
		refresh()
		harness.requests.last(notesPath).answer(failure, status)
		harness.requests.last(countsPath).answer(failure, status)

		expect(harness.controller.view).toMatchObject({ rows: shown, nextCursor: 'after-shown' })
		expect(harness.toast()).toBeUndefined()
		expect(harness.signIns).toBe(0)

		refresh()
		harness.requests.last(notesPath).answer(notesPageFactory.build({ notes }))

		expect(harness.controller.view.rows).toEqual(notes)
	})

	it('drops an answer that arrived although the page was hidden', () => {
		refresh()
		request.abort()
		harness.requests.last(notesPath).answer(notesPageFactory.build({ notes }))

		expect(harness.controller.view.rows).toEqual(shown)
	})
})
