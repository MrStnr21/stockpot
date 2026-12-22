// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { describe, expect, it } from 'bun:test'

import { categoryHint, formatHints, isFormatId } from './format-ids'

describe('format ids', () => {
	describe('isFormatId', () => {
		it.each(['vocabulary', 'brief'])('accepts %s', (id) => {
			expect(isFormatId(id)).toBe(true)
		})

		it.each(['Technology', 'toString', ''])('rejects %p', (id) => {
			expect(isFormatId(id)).toBe(false)
		})
	})

	describe('categoryHint', () => {
		it('sends unknown terms to the built-in Other, not to an added category of the same format', () => {
			expect(categoryHint('Other', 'brief')).toContain('a term you do not recognize')
			expect(categoryHint('Cooking', 'brief')).toBe(formatHints.brief)
		})
	})
})
