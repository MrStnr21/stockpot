// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

export const swipeSlopPx = 10

export const swipeCommitPx = 112

export const swipeTrayPx = 2 * swipeCommitPx

interface SwipeOptions {
	readonly isDisabled: () => boolean
	readonly isOpen: () => boolean
	readonly onOpen: () => void
	readonly onClose: () => void
	readonly onUnderstood: () => void
}

type SwipeTarget = Pick<
	HTMLElement,
	'addEventListener' | 'setPointerCapture' | 'releasePointerCapture' | 'hasPointerCapture'
> & {
	readonly style: Pick<CSSStyleDeclaration, 'setProperty' | 'removeProperty'>
}

interface Drag {
	readonly id: number
	readonly x: number
	readonly y: number
	readonly wasOpen: boolean
	horizontal: boolean
}

function isControl(target: EventTarget | null): boolean {
	return (
		typeof Element !== 'undefined' &&
		target instanceof Element &&
		target.closest('a, button, input') !== null
	)
}

function swipeAxis(dx: number, dy: number): 'horizontal' | 'vertical' | null {
	if (Math.max(Math.abs(dx), Math.abs(dy)) < swipeSlopPx) {
		return null
	}

	return Math.abs(dy) >= Math.abs(dx) ? 'vertical' : 'horizontal'
}

function finishSwipe(options: SwipeOptions, wasOpen: boolean, dx: number) {
	if (wasOpen) {
		if (dx >= swipeSlopPx) {
			options.onClose()
		}

		return
	}

	if (dx >= swipeCommitPx) {
		options.onUnderstood()
	} else if (dx <= -swipeCommitPx / 2) {
		options.onOpen()
	}
}

/**
 * Attach to the moving surface. Translate by `--swipe-drag` when set, otherwise by
 * `-swipeTrayPx` for the open card or zero. The tray stays outside this surface.
 */
export function swipe(options: SwipeOptions): (element: SwipeTarget) => () => void {
	return (element) => {
		element.style.setProperty('touch-action', 'pan-y')

		return attachSwipe(element, options)
	}
}

function attachSwipe(element: SwipeTarget, options: SwipeOptions): () => void {
	const events = new AbortController()
	let drag: Drag | null = null
	let swallowClick = false

	function reset() {
		const active = drag
		drag = null
		element.style.removeProperty('--swipe-drag')

		if (active !== null && active.horizontal && element.hasPointerCapture(active.id)) {
			element.releasePointerCapture(active.id)
		}
	}

	function down(event: PointerEvent) {
		if (drag !== null || !event.isPrimary || event.button !== 0) {
			return
		}

		swallowClick = false

		if (options.isDisabled() || isControl(event.target)) {
			return
		}

		drag = {
			id: event.pointerId,
			x: event.clientX,
			y: event.clientY,
			wasOpen: options.isOpen(),
			horizontal: false,
		}
	}

	function move(event: PointerEvent) {
		if (drag === null || event.pointerId !== drag.id) {
			return
		}

		if (options.isDisabled()) {
			reset()

			return
		}

		const dx = event.clientX - drag.x

		if (!drag.horizontal) {
			const axis = swipeAxis(dx, event.clientY - drag.y)

			if (axis !== 'horizontal') {
				if (axis === 'vertical') {
					reset()
				}

				return
			}

			element.setPointerCapture(drag.id)
			drag.horizontal = true
			swallowClick = true
		}

		const offset = drag.wasOpen ? dx - swipeTrayPx : dx

		element.style.setProperty('--swipe-drag', `${Math.max(offset, -swipeTrayPx)}px`)
	}

	function up(event: PointerEvent) {
		if (drag === null || event.pointerId !== drag.id) {
			return
		}

		const { x, horizontal, wasOpen } = drag
		const dx = event.clientX - x

		reset()

		if (!horizontal || options.isDisabled()) {
			return
		}

		finishSwipe(options, wasOpen, dx)
	}

	function cancel(event: PointerEvent) {
		if (drag?.id === event.pointerId) {
			reset()
		}
	}

	function click(event: MouseEvent) {
		if (swallowClick && event.detail > 0) {
			swallowClick = false
			event.preventDefault()
			event.stopImmediatePropagation()
		}
	}

	const listener = { signal: events.signal }

	element.addEventListener('pointerdown', down, listener)
	element.addEventListener('pointermove', move, listener)
	element.addEventListener('pointerup', up, listener)
	element.addEventListener('pointercancel', cancel, listener)
	element.addEventListener('lostpointercapture', cancel, listener)
	element.addEventListener(
		'pointerleave',
		(event) => {
			if (drag?.horizontal === false) {
				cancel(event)
			}
		},
		listener,
	)
	element.addEventListener('click', click, { ...listener, capture: true })

	return () => {
		events.abort()
		reset()
		element.style.removeProperty('touch-action')
	}
}

/** Attach to the wrapper of the open tray, including the moving surface and tray buttons. */
interface TrayTarget extends EventTarget {
	readonly ownerDocument: Pick<Document, 'addEventListener'>
}

export function dismissSwipeTray(onClose: () => void): (element: TrayTarget) => () => void {
	return (element) => {
		const events = new AbortController()
		const listener = { signal: events.signal, capture: true }

		element.ownerDocument.addEventListener(
			'pointerdown',
			(event) => {
				if (event.isPrimary && event.button === 0 && !event.composedPath().includes(element)) {
					onClose()
				}
			},
			listener,
		)

		element.ownerDocument.addEventListener(
			'keydown',
			(event) => {
				if (event.key === 'Escape' && !event.defaultPrevented) {
					event.preventDefault()
					onClose()
				}
			},
			listener,
		)

		return () => {
			events.abort()
		}
	}
}
