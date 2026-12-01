// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { describe, expect, it } from 'bun:test'

import { accountErrorKey } from './account'

describe('accountErrorKey', () => {
	it('shows an empty code under the code field', () => {
		expect(accountErrorKey({ field: 'code', type: 'non_empty' })).toEqual({
			field: 'code',
			key: 'codeMissing',
		})
	})

	it('shows a code that is too long as a wrong code', () => {
		expect(accountErrorKey({ field: 'code', type: 'max_length' })).toEqual({
			field: 'code',
			key: 'wrongCode',
		})
	})

	it('shows a short password under the password field', () => {
		expect(accountErrorKey({ field: 'password', type: 'min_length' })).toEqual({
			field: 'password',
			key: 'passwordShort',
		})
	})

	it('shows a long password under the password field', () => {
		expect(accountErrorKey({ field: 'password', type: 'max_length' })).toEqual({
			field: 'password',
			key: 'passwordLong',
		})
	})

	it('shows a mismatched confirmation under the confirmation field', () => {
		expect(accountErrorKey({ field: 'confirmation', type: 'check' })).toEqual({
			field: 'confirmation',
			key: 'mismatch',
		})
	})

	it('shows an issue without a known field under the password field', () => {
		expect(accountErrorKey({ field: 'other', type: 'string' })).toEqual({
			field: 'password',
			key: 'passwordShort',
		})
	})

	it('returns null when there is no issue', () => {
		expect(accountErrorKey(null)).toBeNull()
	})
})
