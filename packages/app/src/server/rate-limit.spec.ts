// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import {
	afterEach,
	beforeEach,
	describe,
	expect,
	it,
	setSystemTime,
	spyOn,
	type Mock,
} from 'bun:test'

import { log, type Logger } from './log'
import { createRateLimiter } from './rate-limit'

const start = 10_000

describe('createRateLimiter', () => {
	let retryAfter: ReturnType<typeof createRateLimiter>
	let warn: Mock<Logger['warn']>

	beforeEach(() => {
		setSystemTime(new Date(start))
		retryAfter = createRateLimiter()
		warn = spyOn(log, 'warn').mockImplementation(() => {
			// Keeps the expected warnings out of the test output.
		})
	})

	afterEach(() => {
		setSystemTime()
		warn.mockRestore()
	})

	function fillSuggestions() {
		for (let request = 0; request < 60; request += 1) {
			expect(retryAfter('POST', '/api/suggest', 'device')).toBeNull()
		}
	}

	it('answers with rounded-up seconds until the first window ends', () => {
		fillSuggestions()
		expect(retryAfter('POST', '/api/suggest', 'device')).toBe(60)

		setSystemTime(new Date(start + 1001))
		expect(retryAfter('POST', '/api/suggest', 'device')).toBe(59)

		setSystemTime(new Date(start + 59_999))
		expect(retryAfter('POST', '/api/suggest', 'device')).toBe(1)

		setSystemTime(new Date(start + 60_000))
		fillSuggestions()
		expect(retryAfter('POST', '/api/suggest', 'device')).toBe(60)
	})

	it('renews the session write window for revocation after a backward clock step', () => {
		for (let request = 0; request < 240; request += 1) {
			expect(retryAfter('POST', '/api/notes', 'session')).toBeNull()
		}

		expect(retryAfter('DELETE', '/api/devices/[id]', 'session')).toBe(60)
		setSystemTime(new Date(start - 3_600_000))
		expect(retryAfter('DELETE', '/api/devices/[id]', 'session')).toBeNull()

		for (let request = 1; request < 240; request += 1) {
			expect(retryAfter('POST', '/api/notes', 'session')).toBeNull()
		}

		expect(retryAfter('DELETE', '/api/devices/[id]', 'session')).toBe(60)
	})

	it('warns once for each exhausted bucket in a window', () => {
		fillSuggestions()
		expect(warn).not.toHaveBeenCalled()

		retryAfter('POST', '/api/suggest', 'device')
		retryAfter('POST', '/api/suggest', 'device')
		expect(warn.mock.calls).toEqual([['Rate limit reached', { rule: 'suggest', via: 'device' }]])

		setSystemTime(new Date(start + 60_000))
		fillSuggestions()
		retryAfter('POST', '/api/suggest', 'device')
		expect(warn).toHaveBeenCalledTimes(2)
	})

	it('keeps the session quota available when the device quota is exhausted', () => {
		fillSuggestions()
		expect(retryAfter('POST', '/api/suggest', 'device')).toBe(60)
		expect(retryAfter('POST', '/api/suggest', 'session')).toBeNull()
	})

	it('counts Shortcut posts under a 30-per-minute rule for each credential type', () => {
		for (let request = 0; request < 30; request += 1) {
			expect(retryAfter('POST', '/api/shortcut', 'device')).toBeNull()
		}

		expect(retryAfter('POST', '/api/shortcut', 'device')).toBe(60)
		expect(retryAfter('POST', '/api/shortcut', 'session')).toBeNull()
		expect(retryAfter('GET', '/api/shortcut', 'device')).toBeNull()
		expect(warn.mock.calls).toEqual([['Rate limit reached', { rule: 'shortcut', via: 'device' }]])
		setSystemTime(new Date(start + 60_000))
		expect(retryAfter('POST', '/api/shortcut', 'device')).toBeNull()
	})

	it('limits MCP POSTs to 120 per minute without spending the other quotas', () => {
		for (let request = 0; request < 120; request += 1) {
			expect(retryAfter('POST', '/api/mcp', 'device')).toBeNull()
		}

		expect(retryAfter('POST', '/api/mcp', 'device')).toBe(60)
		expect(retryAfter('POST', '/api/mcp', 'session')).toBeNull()
		expect(retryAfter('GET', '/api/mcp', 'device')).toBeNull()
		expect(retryAfter('POST', '/api/shortcut', 'device')).toBeNull()
		expect(warn.mock.calls).toEqual([['Rate limit reached', { rule: 'mcp', via: 'device' }]])

		for (let request = 0; request < 240; request += 1) {
			expect(retryAfter('POST', '/api/notes', 'device')).toBeNull()
		}

		expect(retryAfter('POST', '/api/notes', 'device')).toBe(60)
		setSystemTime(new Date(start + 60_000))
		expect(retryAfter('POST', '/api/mcp', 'device')).toBeNull()
	})

	it('counts research and suggestions under their first match only', () => {
		fillSuggestions()

		for (let request = 0; request < 10; request += 1) {
			expect(retryAfter('POST', '/api/notes/research', 'device')).toBeNull()
			expect(retryAfter('POST', '/api/notes/[id]/research', 'device')).toBeNull()
			expect(retryAfter('POST', '/api/notes/[id]/deeper', 'device')).toBeNull()
		}

		expect(retryAfter('POST', '/api/notes/research', 'device')).toBe(60)

		for (let request = 0; request < 240; request += 1) {
			expect(retryAfter('POST', '/api/notes', 'device')).toBeNull()
		}

		expect(retryAfter('PATCH', '/api/notes/[id]', 'device')).toBe(60)
	})
})
