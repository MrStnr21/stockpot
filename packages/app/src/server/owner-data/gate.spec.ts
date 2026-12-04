// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { afterEach, describe, expect, it, jest } from 'bun:test'

import { createRequestGate } from './gate'

describe('request gate', () => {
	afterEach(() => {
		jest.useRealTimers()
	})

	it('waits for older requests and keeps the first close in force when a second is refused', async () => {
		const gate = createRequestGate()
		const erase = gate.enter()
		const request = gate.enter()
		const options = { keep: 1, timeoutMs: 15_000 }
		const closing = gate.close(options)

		expect(await gate.close(options)).toBe(false)
		expect(gate.enter()).toBeNull()
		request?.()
		expect(await closing).toBe(true)
		expect(gate.enter()).toBeNull()
		gate.open()
		erase?.()
		expect(gate.enter()).not.toBeNull()
	})

	it('reopens when an earlier request does not leave in time', async () => {
		jest.useFakeTimers()
		const gate = createRequestGate()
		const erase = gate.enter()
		const request = gate.enter()
		const closing = gate.close({ keep: 1, timeoutMs: 15_000 })

		jest.advanceTimersByTime(15_000)

		expect(await closing).toBe(false)
		expect(gate.enter()).not.toBeNull()
		erase?.()
		request?.()
	})
})
