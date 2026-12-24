// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { describe, expect, it } from 'bun:test'
import { briefCardFactory, vocabularyCardFactory } from '#tests/factories/cards'

import { checkAlternatives, checkSummary } from './answer-checks'

describe('answer checks', () => {
	const briefCard = briefCardFactory.build()

	describe('checkSummary', () => {
		it.each([
			['It runs code. It is fast. It is one tool.', true],
			['It runs code. It is fast. It is one tool. It is new.', false],
		])('judges the summary %p of a technology card as %p', (summary, passed) => {
			expect(checkSummary('technology', { summary }, 'en')).toMatchObject({ passed })
		})

		it('does not apply to formats without a short summary', () => {
			expect(checkSummary('brief', briefCard, 'en')).toBeNull()
		})
	})

	describe('checkAlternatives', () => {
		const checked = { source: 'https://example.com/' }

		const unchecked = { source: null }

		it.each([
			['two with a page', { alternatives: [checked, checked] }, true],
			['one without a page', { alternatives: [checked, unchecked] }, false],
			['a single one', { alternatives: [checked] }, false],
			['none, with the reason', { alternatives: [], noAlternatives: 'It is a law.' }, true],
			['none, without a reason', { alternatives: [], noAlternatives: null }, false],
			['an engine that cannot search', { alternatives: [unchecked, unchecked] }, null],
			[
				'options left unchecked by an engine that searched',
				{ alternatives: [unchecked, unchecked], sources: [{ url: 'https://example.com/' }] },
				false,
			],
			['a report with two', { existing: [checked, checked], noExisting: null }, true],
		])('judges %s', (_name, card, passed) => {
			expect(checkAlternatives('technology', card)).toMatchObject({ passed })
		})

		it('does not apply to a word, or to a brief that needs none', () => {
			expect(checkAlternatives('vocabulary', vocabularyCardFactory.build())).toBeNull()
			expect(checkAlternatives('brief', briefCard)).toBeNull()
		})
	})
})
