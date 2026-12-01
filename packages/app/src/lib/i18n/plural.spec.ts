// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { describe, expect, it } from 'bun:test'

import { pluralForm } from './plural'

const forms = { one: 'one', few: 'few', many: 'many', other: 'other' }

describe('pluralForm', () => {
	it.each([
		[1, 'one'],
		[0, 'other'],
		[2, 'other'],
		[5, 'other'],
		[21, 'other'],
		[1.5, 'other'],
	] as const)('picks the English form of %p: %s', (count, form) => {
		expect(pluralForm('en', count, forms)).toBe(form)
	})

	it.each([
		[1, 'one'],
		[21, 'one'],
		[2, 'few'],
		[4, 'few'],
		[22, 'few'],
		[0, 'many'],
		[5, 'many'],
		[11, 'many'],
		[12, 'many'],
		[1.5, 'other'],
	] as const)('picks the Russian form of %p: %s', (count, form) => {
		expect(pluralForm('ru', count, forms)).toBe(form)
	})
})
