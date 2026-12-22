// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { describe, expect, it } from 'bun:test'
import { reportCardFactory } from '#tests/factories/cards'

import { withoutSourceNumbers } from './source-numbers'

describe('withoutSourceNumbers', () => {
	it('removes numbers that cite sources by position, at any depth', () => {
		const card = reportCardFactory.build({
			summary: 'Reads receipts [1], then compares prices.',
			existing: [{ name: 'Grocy', note: 'Keeps a price history. [4, 5]' }],
			risks: ['Package sizes differ. [1][2–3]'],
		})

		expect(withoutSourceNumbers(card)).toEqual({
			...card,
			summary: 'Reads receipts, then compares prices.',
			existing: [{ name: 'Grocy', note: 'Keeps a price history.' }],
			risks: ['Package sizes differ.'],
		})
	})

	it('keeps other brackets, a text that is only a number, and the sources as they are', () => {
		const card = reportCardFactory.build({
			summary: 'Spaced practice [2022] works [sic].',
			risks: ['[1]'],
			sources: [{ title: 'Receipts [1]', url: 'https://example.com/?page=[1]' }],
		})

		expect(withoutSourceNumbers(card)).toEqual(card)
	})
})
