// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

interface CloseOptions {
	readonly keep: number
	readonly timeoutMs: number
}

export interface RequestGate {
	/** Registers a request and returns its release callback, or refuses it while closed. */
	readonly enter: () => (() => void) | null
	/** Closes the gate once. A timed-out close reopens it; a competing close leaves it alone. */
	readonly close: (options: CloseOptions) => Promise<boolean>
	readonly open: () => void
}

export function createRequestGate(): RequestGate {
	let count = 0
	let closed = false
	let checkDrain: (() => void) | undefined

	return {
		enter() {
			if (closed) {
				return null
			}

			count += 1

			return () => {
				count -= 1
				checkDrain?.()
			}
		},

		async close({ keep, timeoutMs }) {
			if (closed) {
				return false
			}

			closed = true
			const { promise, resolve } = Promise.withResolvers<boolean>()

			const timer = setTimeout(() => {
				resolve(false)
			}, timeoutMs)

			checkDrain = () => {
				if (count <= keep) {
					resolve(true)
				}
			}

			checkDrain()

			const drained = await promise

			clearTimeout(timer)
			checkDrain = undefined
			closed = drained

			return drained
		},

		open() {
			closed = false
		},
	}
}

export const requestGate = createRequestGate()
