// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { afterEach, beforeEach, describe, expect, it } from 'bun:test'

import { swipe, swipeCommitPx, swipeSlopPx, swipeTrayPx } from './swipe'

describe('swipe', () => {
	let surface: EventTarget
	let styles: Map<string, string>
	let capture: Set<number>
	let calls: string[]
	let isOpen: boolean
	let isDisabled: boolean
	let detach: () => void

	beforeEach(() => {
		surface = new EventTarget()
		styles = new Map()
		capture = new Set()
		calls = []
		isOpen = false
		isDisabled = false
		detach = swipe({
			isDisabled: () => isDisabled,
			isOpen: () => isOpen,
			onOpen: () => {
				isOpen = true
				calls.push('open')
			},
			onClose: () => {
				isOpen = false
				calls.push('close')
			},
			onUnderstood: () => {
				calls.push('understood')
			},
		})(
			Object.assign(surface, {
				style: {
					setProperty: (name: string, value: string) => {
						styles.set(name, value)
					},
					removeProperty: (name: string) => {
						const value = styles.get(name) ?? ''
						styles.delete(name)

						return value
					},
				},
				setPointerCapture: (id: number) => {
					capture.add(id)
				},
				hasPointerCapture: (id: number) => capture.has(id),
				releasePointerCapture: (id: number) => {
					capture.delete(id)
				},
			}),
		)
	})

	afterEach(() => {
		detach()
	})

	function pointer(
		type: string,
		fields: Partial<
			Pick<PointerEvent, 'clientX' | 'clientY' | 'button' | 'isPrimary' | 'pointerId'>
		> = {},
	) {
		surface.dispatchEvent(
			Object.assign(
				new Event(type),
				{ clientX: 0, clientY: 0, button: 0, isPrimary: true, pointerId: 1 },
				fields,
			),
		)
	}

	function dragTo(clientX: number) {
		pointer('pointerdown')
		pointer('pointermove', { clientX })
		pointer('pointerup', { clientX })
	}

	function click(detail = 1) {
		const event = Object.assign(new Event('click', { cancelable: true }), { detail })
		surface.dispatchEvent(event)

		return event.defaultPrevented
	}

	it('leaves vertical scrolling and ordinary clicks alone', () => {
		expect(styles.get('touch-action')).toBe('pan-y')
		pointer('pointerdown')
		pointer('pointermove', { clientX: swipeSlopPx, clientY: swipeSlopPx })
		pointer('pointermove', { clientX: swipeCommitPx * 2 })
		pointer('pointerup', { clientX: swipeCommitPx * 2 })

		expect(calls).toEqual([])
		expect(capture.size).toBe(0)
		expect(click()).toBe(false)
	})

	it('locks horizontally at 10 px, translates, then commits at exactly 112 px', () => {
		pointer('pointerdown')
		pointer('pointermove', { clientX: swipeSlopPx - 1 })
		expect(styles.has('--swipe-drag')).toBe(false)
		pointer('pointermove', { clientX: swipeSlopPx })
		expect(styles.get('--swipe-drag')).toBe('10px')
		expect(capture.has(1)).toBe(true)
		pointer('pointerup', { clientX: swipeCommitPx })

		expect(calls).toEqual(['understood'])
		expect(styles.has('--swipe-drag')).toBe(false)
		expect(capture.size).toBe(0)
		expect(click(0)).toBe(false)
		expect(click()).toBe(true)
		expect(click()).toBe(false)
	})

	it('springs back below either commit threshold', () => {
		dragTo(swipeCommitPx - 1)
		expect(click()).toBe(true)
		dragTo(-swipeCommitPx / 2 + 1)
		expect(styles.has('--swipe-drag')).toBe(false)
		expect(calls).toEqual([])
	})

	it('reveals two action widths to the left and closes them with a right swipe', () => {
		expect(swipeTrayPx).toBe(224)
		dragTo(-swipeCommitPx / 2)
		expect(calls).toEqual(['open'])
		dragTo(swipeCommitPx)
		expect(calls).toEqual(['open', 'close'])
	})

	it('cancels a horizontal drag without invoking an action', () => {
		pointer('pointerdown')
		pointer('pointermove', { clientX: swipeCommitPx })
		pointer('pointercancel')
		pointer('pointerup', { clientX: swipeCommitPx })

		expect(calls).toEqual([])
		expect(capture.size).toBe(0)
		expect(styles.has('--swipe-drag')).toBe(false)
	})

	it('ignores disabled cards, other buttons, and secondary pointers', () => {
		isDisabled = true
		dragTo(swipeCommitPx)
		isDisabled = false
		pointer('pointerdown', { button: 2 })
		pointer('pointermove', { clientX: swipeCommitPx })
		pointer('pointerup', { clientX: swipeCommitPx })
		pointer('pointerdown', { isPrimary: false })
		pointer('pointermove', { clientX: swipeCommitPx })
		pointer('pointerup', { clientX: swipeCommitPx })
		expect(calls).toEqual([])
	})
})
