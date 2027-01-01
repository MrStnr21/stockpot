// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { drainMicrotasks } from 'bun:jsc'
import { afterEach, beforeEach, describe, expect, it, jest } from 'bun:test'
import { todayBrowser } from '#tests/setup/today-controller'

import { refreshOnReturn, returnPauseMs, type ReturnRefresh } from './return-refresh'

interface Sent {
	readonly signal: AbortSignal
	readonly finish: () => void
}

function pause() {
	jest.advanceTimersByTime(returnPauseMs)
}

describe('refreshOnReturn', () => {
	let browser: ReturnType<typeof todayBrowser>
	let sent: Sent[]
	let reloads: number
	let returns: ReturnRefresh

	function finish(index: number) {
		sent[index]?.finish()
		drainMicrotasks()
	}

	beforeEach(() => {
		jest.useFakeTimers()
		browser = todayBrowser()
		sent = []
		reloads = 0
		returns = refreshOnReturn(browser, {
			refresh: async (signal) => {
				const { promise, resolve } = Promise.withResolvers<null>()

				sent.push({
					signal,
					finish: () => {
						resolve(null)
					},
				})
				await promise
			},
			reload: () => {
				reloads += 1
			},
		})
	})

	afterEach(() => {
		returns.stop()
		jest.useRealTimers()
	})

	it('sends one request for the events of one return', () => {
		browser.setVisibility('hidden')
		browser.setVisibility('visible')
		browser.window.dispatchEvent(new Event('focus'))
		browser.window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: false }))
		returns.ask()
		pause()

		expect(sent).toHaveLength(1)
	})

	it('looks once more after a request on its way, however many events ask', () => {
		returns.ask()
		pause()
		returns.ask()
		browser.window.dispatchEvent(new Event('focus'))
		returns.ask()
		pause()

		expect(sent).toHaveLength(1)

		finish(0)
		pause()
		finish(1)
		pause()

		expect(sent).toHaveLength(2)
	})

	it('sends nothing while hidden, and drops what was planned or on its way', () => {
		returns.ask()
		browser.setVisibility('hidden')
		browser.window.dispatchEvent(new Event('focus'))
		browser.window.dispatchEvent(new Event('online'))
		returns.ask()
		pause()

		expect(sent).toHaveLength(0)

		browser.setVisibility('visible')
		pause()
		returns.ask()
		browser.setVisibility('hidden')
		finish(0)
		pause()

		expect(sent.map(({ signal }) => signal.aborted)).toEqual([true])
	})

	it('replaces a request that the lost connection left behind', () => {
		returns.ask()
		pause()
		browser.window.dispatchEvent(new Event('online'))
		pause()
		finish(0)

		expect(sent.map(({ signal }) => signal.aborted)).toEqual([true, false])
	})

	it('loads the list again for a page the browser kept, once', () => {
		browser.window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }))
		browser.window.dispatchEvent(new Event('focus'))
		pause()

		expect({ reloads, sent: sent.length }).toEqual({ reloads: 1, sent: 0 })
	})

	it('hears nothing once stopped', () => {
		returns.ask()
		returns.stop()
		browser.window.dispatchEvent(new Event('focus'))
		pause()

		expect(sent).toHaveLength(0)
	})
})
