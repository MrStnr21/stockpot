// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { describe, expect, it } from 'bun:test'
import { citedSourceFactory, optionFactory, reportCardFactory } from '#tests/factories/cards'

import { withoutSourceNumbers } from './source-numbers'

describe('withoutSourceNumbers', () => {
	const grocy = optionFactory.build({ source: 'https://example.com/?item=[1]' })

	it('removes numbers that cite sources by position, at any depth', () => {
		const card = reportCardFactory.build({
			summary: 'Grocy [4] reads receipts [1], then compares prices.',
			existing: [{ ...grocy, pros: 'Keeps a price history. [4, 5]' }],
			risks: ['Package sizes differ. [1][2–3]'],
		})

		expect(withoutSourceNumbers(card)).toEqual({
			...card,
			summary: 'Grocy reads receipts, then compares prices.',
			existing: [{ ...grocy, pros: 'Keeps a price history.' }],
			risks: ['Package sizes differ.'],
		})
	})

	it('keeps other brackets, a text that is only a number, and the sources as they are', () => {
		const card = reportCardFactory.build({
			summary: 'Spaced practice [2022] works [sic].',
			risks: ['[1]', 'Clamp scores to [1, 10] before ranking.', 'Reads items[1].price only.'],
			sources: [
				citedSourceFactory.build({
					title: 'Receipts [1]',
					url: 'https://example.com/?page=[1]',
				}),
			],
		})

		expect(withoutSourceNumbers(card)).toEqual(card)
	})
})
