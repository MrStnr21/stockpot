// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { describe, expect, it } from 'bun:test'
import {
	cardInputFactory,
	firstCardInput,
	privateNoteFactory,
	suggestInputFactory,
} from '#tests/factories/engine-input'

import { redactPrivate } from './contract'
import { buildPrompt } from './prompt'

const searching = { canSearch: true }

describe('buildPrompt', () => {
	describe('for a card', () => {
		const input = redactPrivate(cardInputFactory.build({ language: 'ru' }))
		const prompt = buildPrompt(input, searching)

		it('puts the sections in the documented order', () => {
			const headings = prompt.split('\n').filter((line) => line.startsWith('# '))

			expect(headings).toEqual([
				'# Rules',
				'# Task',
				'# Format',
				'# Category',
				'# Note',
				'# Earlier cards',
			])
		})

		it('names the card language', () => {
			expect(prompt).toContain('Write for the reader in Russian (ru).')
		})

		it('carries the note, the category and the earlier cards', () => {
			expect(prompt).toContain(`Term: ${input.note.term}`)
			expect(prompt).toContain(`As typed: ${input.note.text}`)
			expect(prompt).toContain(input.category.instructions ?? '')
			expect(prompt).toContain(JSON.stringify(input.previous))
		})

		it('keeps the JSON Schema out of the prompt', () => {
			expect(prompt).not.toContain('"additionalProperties"')
		})
	})

	describe('for a private note', () => {
		const card = cardInputFactory.build({ note: privateNoteFactory.build() })
		const prompt = buildPrompt(redactPrivate(card), searching)

		it('gives only the term', () => {
			expect(prompt).toContain(`# Note\nTerm: ${card.note.term}\n\n# Earlier cards`)
			expect(prompt).not.toContain('As typed:')
		})

		it('says that the earlier cards are withheld, without their content', () => {
			expect(prompt).toContain('they cannot be shown to you')
			expect(prompt).not.toContain('given below')
			expect(prompt).not.toContain(JSON.stringify(card.previous))
		})
	})

	describe('for a first card', () => {
		it('names no earlier cards', () => {
			const input = redactPrivate(firstCardInput())

			expect(buildPrompt(input, searching)).toEndWith(`Link: ${input.note.url}`)
		})
	})

	describe('for a suggestion', () => {
		const prompt = buildPrompt(redactPrivate(suggestInputFactory.build()), searching)

		it('lists the categories with their hints', () => {
			expect(prompt).toContain(
				'- technology: Technology\n- english: English, Words and phrases to learn',
			)
		})
	})

	describe('for an engine that cannot search', () => {
		const prompt = buildPrompt(redactPrivate(cardInputFactory.build()), { canSearch: false })

		it('asks for no sources', () => {
			expect(prompt).toContain('leave every list of sources empty')
			expect(prompt).not.toContain('Link only to pages you opened')
		})
	})
})
