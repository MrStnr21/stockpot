// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { beforeEach, describe, expect, it, mock } from 'bun:test'
import { todayApi, todayBrowser, todayItemFactory, todayView } from '#tests/setup/today-controller'

import type { TodayItem, TodayView } from '../shared/today'
import type { TodayApi, TodayResult } from './today-api'
import { TodayController } from './today-controller.svelte'

describe('TodayController', () => {
	describe('actions', () => {
		let item: TodayItem

		beforeEach(() => {
			item = todayItemFactory.build()
		})

		it('drops a missing item from the view and updates progress', async () => {
			const next = todayItemFactory.build()

			const controller = new TodayController(
				todayView([item, next]),
				todayApi({
					act: async () => ({ kind: 'missing' }),
				}),
			)

			await controller.act(item.card.noteId, 'understood')

			expect(controller.state.view.items).toEqual([next])
			expect(controller.state.progress).toMatchObject({ total: 1, open: 1, read: 0 })
			expect(controller.state.toast).toEqual({ kind: 'missing' })
			controller.dismissToast()
			expect(controller.state.toast).toBeNull()
		})

		it('refetches the entire view on conflict', async () => {
			const saved = { ...item, action: 'kept', actedBy: 'today' } as const

			const controller = new TodayController(
				todayView([item]),
				todayApi({
					act: async () => ({ kind: 'conflict' }),
					today: async () => ({ kind: 'ok', value: todayView([saved]) }),
				}),
			)

			await controller.act(item.card.noteId, 'dismissed')
			expect(controller.state.doneItems).toEqual([saved])
		})

		it('redirects on unauthorized', async () => {
			const signIn = mock<() => void>()

			const controller = new TodayController(
				todayView([item]),
				todayApi({ act: async () => ({ kind: 'unauthorized' }) }),
				signIn,
			)

			await controller.act(item.card.noteId, 'kept')
			expect(signIn).toHaveBeenCalledTimes(1)
		})

		it('optimistically restores a done row to its original position and rolls back failed Undo', async () => {
			const saved = { ...item, action: 'dismissed', actedBy: 'today' } as const
			const second = todayItemFactory.build()
			const save = Promise.withResolvers<TodayResult<TodayItem>>()
			const submitUndo = mock<TodayApi['undo']>(async () => save.promise)
			const view = todayView([saved, second])

			const controller = new TodayController(view, todayApi({ undo: submitUndo }))

			const undo = controller.undo(item.card.noteId)
			expect(submitUndo).toHaveBeenCalledWith(view.digest?.id, item.card.noteId, 'dismissed')
			expect(controller.state.openItems).toEqual([item, second])
			expect(controller.isBusy(item.card.noteId)).toBe(true)
			save.resolve({ kind: 'failed' })
			await undo
			expect(controller.state.view.items).toEqual([saved, second])
			expect(controller.state.toast).toEqual({ kind: 'failed' })
		})

		it('offers one swipe tray and refuses Undo for items acted on elsewhere', async () => {
			const second = todayItemFactory.build()
			const kept = todayItemFactory.build({ action: 'kept', actedBy: 'elsewhere' })
			const undo = mock(todayApi().undo)
			const controller = new TodayController(todayView([item, second, kept]), todayApi({ undo }))

			controller.openTray(item.card.noteId)
			controller.openTray(second.card.noteId)
			expect(controller.state.openTrayId).toBe(second.card.noteId)
			controller.closeTray()
			expect(controller.state.openTrayId).toBeNull()
			await controller.undo(kept.card.noteId)
			expect(undo).not.toHaveBeenCalled()
		})
	})

	describe('page lifecycle', () => {
		let item: TodayItem

		beforeEach(() => {
			item = todayItemFactory.build()
		})

		it('opens once at a visible mount and preserves the opened flag on refresh', async () => {
			const browser = todayBrowser()
			const opened = mock(todayApi().opened)
			opened.mockResolvedValueOnce({ kind: 'ok', value: null })
			const initial = todayView([item])

			const controller = new TodayController(
				initial,
				todayApi({
					opened,
					today: async () => ({ kind: 'ok', value: initial }),
				}),
			)

			const unmount = controller.mount(browser)
			await controller.refresh()
			browser.setVisibility('hidden')
			browser.setVisibility('visible')

			expect(opened.mock.calls).toEqual([[42]])
			expect(controller.state.view.digest?.isOpened).toBe(true)
			unmount()
		})

		it('waits until visible and retries only once on a later visible transition', async () => {
			const browser = todayBrowser('hidden')
			const opened = mock(todayApi().opened)
			const controller = new TodayController(todayView([item]), todayApi({ opened }))
			const unmount = controller.mount(browser)

			expect(opened).not.toHaveBeenCalled()
			browser.setVisibility('visible')
			await controller.refresh()
			expect(opened).toHaveBeenCalledTimes(1)
			browser.setVisibility('hidden')
			browser.setVisibility('visible')
			await controller.refresh()
			browser.setVisibility('hidden')
			browser.setVisibility('visible')
			expect(opened).toHaveBeenCalledTimes(2)
			unmount()
		})

		it('never marks a stored offline page opened, and blocks writes while offline', async () => {
			const browser = todayBrowser()
			browser.document.documentElement.dataset.connection = 'offline'
			const opened = mock(todayApi().opened)
			const act = mock(todayApi().act)
			const undo = mock(todayApi().undo)
			const more = mock(todayApi().more)
			const saved = todayItemFactory.build({ action: 'kept', actedBy: 'today' })

			const controller = new TodayController(
				{ ...todayView([item, saved]), tomorrow: { count: 1, terms: [] } },
				todayApi({ opened, act, undo, more }),
			)

			const unmount = controller.mount(browser)
			expect(controller.state.offline).toBe(true)
			await controller.act(item.card.noteId, 'kept')
			await controller.undo(saved.card.noteId)
			await controller.more()
			expect(act).not.toHaveBeenCalled()
			expect(undo).not.toHaveBeenCalled()
			expect(more).not.toHaveBeenCalled()
			delete browser.document.documentElement.dataset.connection
			browser.window.dispatchEvent(new Event('online'))
			browser.setVisibility('hidden')
			browser.setVisibility('visible')
			expect(controller.state.offline).toBe(false)
			expect(opened).not.toHaveBeenCalled()
			unmount()
		})

		it('replaces a stored copy with the server’s digest once it answers, then marks that opened', async () => {
			const browser = todayBrowser()
			browser.document.documentElement.dataset.connection = 'offline'
			const read = Promise.withResolvers<TodayResult<TodayView>>()
			const marked = Promise.withResolvers<number>()

			const opened = mock<TodayApi['opened']>(async (digestId) => {
				marked.resolve(digestId)

				return { kind: 'ok', value: null }
			})

			const next = todayItemFactory.build()

			const morning = {
				...todayView([next]),
				digest: { id: 43, day: '2026-11-20', isOpened: false },
			}

			const controller = new TodayController(
				todayView([item]),
				todayApi({ opened, today: async () => read.promise }),
			)

			const unmount = controller.mount(browser)
			expect(controller.state.offline).toBe(true)
			read.resolve({ kind: 'ok', value: morning })

			expect(await marked.promise).toBe(43)
			expect(controller.state.openItems).toEqual([next])
			expect(controller.state.offline).toBe(false)
			expect(browser.document.documentElement.dataset.connection).toBeUndefined()
			unmount()
		})

		it('checks navigator offline and never marks an empty digest opened', () => {
			const browser = todayBrowser()
			const opened = mock(todayApi().opened)
			const controller = new TodayController(todayView([]), todayApi({ opened }))
			const unmount = controller.mount(browser)
			browser.navigator.onLine = false
			browser.window.dispatchEvent(new Event('offline'))

			expect(controller.state.offline).toBe(true)
			expect(opened).not.toHaveBeenCalled()
			unmount()
		})

		it('refreshes only persisted pageshow events and removes listeners on unmount', () => {
			const browser = todayBrowser('hidden')
			const today = mock(todayApi().today)
			const controller = new TodayController(todayView([item]), todayApi({ today }))
			const unmount = controller.mount(browser)

			browser.window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: false }))
			browser.window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }))
			unmount()
			browser.setVisibility('visible')

			expect(today).toHaveBeenCalledTimes(1)
			expect(today.mock.calls[0]?.[0].aborted).toBe(true)
		})
	})
})
