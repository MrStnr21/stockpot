// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { afterEach, beforeEach, describe, expect, it } from 'bun:test'

import { dismissSwipeTray } from './swipe'

describe('dismissSwipeTray', () => {
	let page: EventTarget
	let tray: EventTarget & { ownerDocument: EventTarget }
	let closed: number
	let detach: () => void

	beforeEach(() => {
		page = new EventTarget()
		tray = Object.assign(new EventTarget(), { ownerDocument: page })
		closed = 0
		detach = dismissSwipeTray(() => {
			closed += 1
		})(tray)
	})

	afterEach(() => {
		detach()
	})

	function tap(path: EventTarget[]) {
		page.dispatchEvent(
			Object.assign(new Event('pointerdown'), {
				isPrimary: true,
				button: 0,
				composedPath: () => path,
			}),
		)
	}

	it('dismisses on an outside tap and leaves taps on the tray alone', () => {
		tap([tray, page])
		expect(closed).toBe(0)
		tap([page])
		expect(closed).toBe(1)
	})

	it('dismisses on Escape and detaches both listeners on cleanup', () => {
		const escape = Object.assign(new Event('keydown', { cancelable: true }), { key: 'Escape' })
		page.dispatchEvent(escape)

		expect(escape.defaultPrevented).toBe(true)
		expect(closed).toBe(1)

		detach()
		tap([page])
		page.dispatchEvent(Object.assign(new Event('keydown'), { key: 'Escape' }))
		expect(closed).toBe(1)
	})
})
