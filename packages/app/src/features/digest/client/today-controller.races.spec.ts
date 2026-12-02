// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { beforeEach, describe, expect, it, mock } from 'bun:test'
import { todayApi, todayItemFactory, todayView } from '#tests/setup/today-controller'

import type { TodayItem, TodayView } from '../shared/today'
import type { TodayResult } from './today-api'
import { TodayController } from './today-controller.svelte'

describe('TodayController races', () => {
	let first: TodayItem
	let second: TodayItem
	let initial: TodayView

	beforeEach(() => {
		first = todayItemFactory.build()
		second = todayItemFactory.build()
		initial = todayView([first, second])
	})

	it('submits one request across repeat taps and rejects an early undo', async () => {
		const save = Promise.withResolvers<TodayResult<TodayItem>>()
		const act = mock(async () => save.promise)
		const undo = mock(todayApi().undo)
		const controller = new TodayController(initial, todayApi({ act, undo }))
		const { noteId } = first.card

		const change = controller.act(noteId, 'understood')

		await controller.act(noteId, 'dismissed')
		await controller.undo(noteId)
		expect(act).toHaveBeenCalledTimes(1)
		expect(undo).not.toHaveBeenCalled()
		expect(controller.isBusy(noteId)).toBe(true)
		expect(controller.state.progress.read).toBe(1)

		const saved = { ...first, action: 'understood', actedBy: 'today' } as const
		save.resolve({ kind: 'ok', value: saved })
		await change
		expect(controller.state.doneItems).toEqual([saved])
		expect(controller.isBusy(noteId)).toBe(false)
	})

	it('merges out-of-order answers for different notes in the order the owner acted', async () => {
		const firstSave = Promise.withResolvers<TodayResult<TodayItem>>()
		const secondSave = Promise.withResolvers<TodayResult<TodayItem>>()
		const act = mock(todayApi().act)
		act.mockReturnValueOnce(firstSave.promise).mockReturnValueOnce(secondSave.promise)

		const controller = new TodayController(initial, todayApi({ act }))
		const firstChange = controller.act(second.card.noteId, 'kept')
		const secondChange = controller.act(first.card.noteId, 'deeper')

		const deeper = { ...first, action: 'deeper', actedBy: 'today', deeperLevel: 2 } as const
		const kept = { ...second, action: 'kept', actedBy: 'today' } as const
		secondSave.resolve({ kind: 'ok', value: deeper })
		await secondChange
		firstSave.resolve({ kind: 'ok', value: kept })
		await firstChange

		expect(controller.state.doneItems).toEqual([kept, deeper])
		expect(controller.state.progress).toMatchObject({ read: 2, open: 0, allRead: true })
	})

	it('replays a pending action on a refresh and rolls back to that refresh on failure', async () => {
		const save = Promise.withResolvers<TodayResult<TodayItem>>()
		const elsewhere = { ...second, action: 'kept', actedBy: 'elsewhere' } as const

		const controller = new TodayController(
			initial,
			todayApi({
				act: async () => save.promise,
				today: async () => ({ kind: 'ok', value: todayView([first, elsewhere]) }),
			}),
		)

		const change = controller.act(first.card.noteId, 'deeper')
		await controller.refresh()
		expect(controller.state.doneItems.map(({ action }) => action)).toEqual(['kept', 'deeper'])
		expect(controller.state.progress.read).toBe(2)

		save.resolve({ kind: 'unavailable' })
		await change

		expect(controller.state.view.items).toEqual([first, elsewhere])
		expect(controller.state.toast).toEqual({ kind: 'unavailable' })
	})

	it('preserves a settled action when an older refresh arrives later', async () => {
		const read = Promise.withResolvers<TodayResult<TodayView>>()
		const saved = { ...first, action: 'kept', actedBy: 'today' } as const

		const controller = new TodayController(
			initial,
			todayApi({
				act: async () => ({ kind: 'ok', value: saved }),
				today: async () => read.promise,
			}),
		)

		const refresh = controller.refresh()
		await controller.act(first.card.noteId, 'kept')
		read.resolve({ kind: 'ok', value: initial })
		await refresh

		expect(controller.state.view.items).toEqual([saved, second])
	})

	it('aborts superseded reads and ignores a response even when the fetch resolves after abort', async () => {
		const earlier = Promise.withResolvers<TodayResult<TodayView>>()
		const later = Promise.withResolvers<TodayResult<TodayView>>()
		const today = mock(todayApi().today)
		today.mockReturnValueOnce(earlier.promise).mockReturnValueOnce(later.promise)
		const controller = new TodayController(initial, todayApi({ today }))

		const firstRead = controller.refresh()
		const secondRead = controller.refresh()

		expect(today.mock.calls[0]?.[0].aborted).toBe(true)

		later.resolve({ kind: 'ok', value: todayView([second]) })
		await secondRead
		earlier.resolve({ kind: 'ok', value: initial })
		await firstRead
		expect(controller.state.view.items).toEqual([second])
	})

	it('keeps item answers for the displayed digest when it changes during a request', async () => {
		const save = Promise.withResolvers<TodayResult<TodayItem>>()
		const next = { ...initial, digest: { id: 43, day: '2026-11-20', isOpened: true } }

		const controller = new TodayController(
			initial,
			todayApi({
				act: async () => save.promise,
				today: async () => ({ kind: 'ok', value: next }),
			}),
		)

		const change = controller.act(first.card.noteId, 'kept')
		await controller.refresh()
		save.resolve({ kind: 'missing' })
		await change
		expect(controller.state.view).toEqual(next)
		expect(controller.state.toast).toBeNull()
	})

	it('adds cards once and keeps an item action that settled during the extension', async () => {
		const extra = todayItemFactory.build()
		const moreRead = Promise.withResolvers<TodayResult<TodayView>>()
		const more = mock(todayApi().more)
		more.mockReturnValueOnce(moreRead.promise)
		const saved = { ...first, action: 'understood', actedBy: 'today' } as const

		const controller = new TodayController(
			{ ...initial, tomorrow: { count: 1, terms: [extra.card.title] } },
			todayApi({ more, act: async () => ({ kind: 'ok', value: saved }) }),
		)

		const extension = controller.more()
		await controller.more()
		expect(more).toHaveBeenCalledTimes(1)
		expect(controller.state.addingMore).toBe(true)
		await controller.act(first.card.noteId, 'understood')

		moreRead.resolve({ kind: 'ok', value: todayView([first, second, extra]) })
		await extension
		expect(controller.state.view.items).toEqual([saved, second, extra])
		expect(controller.state.addingMore).toBe(false)
	})
})
