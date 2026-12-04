// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { describe, expect, it } from 'bun:test'

import { eraseFailure } from './erase-outcome'

describe('eraseFailure', () => {
	it.each([
		[403, 'wrong_password', 'wrongPassword'],
		[429, 'throttled', 'throttled'],
		[429, 'rate_limited', 'throttled'],
		[409, 'busy', 'busy'],
		[503, 'erasing', 'busy'],
		[503, 'stopping', 'stopping'],
		[500, 'erase_failed', 'failed'],
	] as const)('says nothing was deleted for %i %s', (status, code, failure) => {
		expect(eraseFailure({ status, code })).toBe(failure)
	})

	it.each([
		[502, 'unreadable'],
		[504, 'unreadable'],
		[503, 'unreadable'],
		[500, 'unreadable'],
		[500, 'internal'],
		[409, 'export_running'],
		[403, 'session_required'],
		[400, 'invalid_body'],
		[418, 'teapot'],
		[200, 'unreadable'],
		[0, 'network'],
	] as const)(
		'reloads for %i %s, which does not prove that nothing was deleted',
		(status, code) => {
			expect(eraseFailure({ status, code })).toBe('reload')
		},
	)
})
