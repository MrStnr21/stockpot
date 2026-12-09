// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { describe, expect, it } from 'bun:test'

import { firstShortcutMenu, shortcutCategories, staleShortcutStep } from './shortcut'
import { shortcutCapture, stepKey } from './shortcut-protocol'
import type { CategorySuggestion } from './suggest'

const categories = [
	{ id: 3, name: 'Concept' },
	{ id: 7, name: 'Other' },
	{ id: 12, name: 'Technology' },
	{ id: 10, name: 'Language' },
]

const suggestion: CategorySuggestion = {
	categories: [12, 404, 12],
	senses: [],
	language: 'en',
	pending: false,
	source: 'engine',
}

function captured(input = 'Kafka', url: string | null = null) {
	const capture = shortcutCapture(input, url)

	if (capture === null) {
		throw new Error('Expected a usable capture')
	}

	return capture
}

function first(options: Partial<Parameters<typeof firstShortcutMenu>[0]> = {}) {
	return firstShortcutMenu({
		capture: captured(),
		categories,
		suggestion,
		history: [],
		shownAt: () => null,
		...options,
	})
}

function seenMatch(lastCard: { noteId: number } | null) {
	return {
		categoryId: 12,
		state: 'seen',
		note: { id: 8, status: 'read' },
		lastCard,
	} as const
}

describe('Shortcut capture', () => {
	describe('menus', () => {
		it('puts suggested categories first and fills the three choices in owner order', () => {
			expect(first()).toEqual({
				v: 1,
				kind: 'menu',
				prompt: 'Save “Kafka” as',
				items: ['Technology', 'Concept', 'Other', 'All categories…', 'Research now…', 'Private…'],
				steps: {
					Technology: 'save:save:12',
					Concept: 'save:save:3',
					Other: 'save:save:7',
					'All categories…': 'all:save',
					'Research now…': 'menu:research:12.3.7',
					'Private…': 'menu:private:12.3.7',
				},
			})
		})

		it.each([{ ...suggestion, pending: true }, { ...suggestion, source: 'none' as const }, null])(
			'uses owner order after a pending, empty or failed suggestion (%j)',
			(fallback) => {
				expect(first({ suggestion: fallback })).toMatchObject({
					items: ['Concept', 'Other', 'Technology', 'All categories…', 'Research now…', 'Private…'],
				})
			},
		)

		it('puts two known senses ahead of a seen match and ignores senses in removed categories', () => {
			const senses = [
				{ sense: 'Streaming', categoryId: 12 },
				{ sense: 'Unknown', categoryId: 999 },
				{ sense: 'Baseball', categoryId: 7 },
			]

			const history = [seenMatch(null)]

			expect(first({ suggestion: { ...suggestion, senses }, history })).toMatchObject({
				prompt: 'Which “Kafka”?\nEach meaning gets its own card',
				items: ['Streaming (Technology)', 'Baseball (Other)', 'None of these…'],
				steps: {
					'Streaming (Technology)': 'save:save:12',
					'Baseball (Other)': 'save:save:7',
					'None of these…': 'menu:save:12.3.7',
				},
			})
			expect(
				first({ suggestion: { ...suggestion, senses: senses.slice(0, 2) }, history }),
			).toMatchObject({ prompt: 'Already seen: Kafka\nTechnology' })
		})

		it('offers the repeat and card actions for a seen note with a card', () => {
			expect(
				first({
					history: [seenMatch({ noteId: 8 })],
					shownAt: () => new Date(2026, 10, 12),
				}),
			).toMatchObject({
				prompt: 'Already seen: Kafka\nTechnology · read 12 Nov',
				items: ['Save as repeat', 'Open card', 'Different meaning…'],
				steps: {
					'Save as repeat': 'repeat:12',
					'Open card': 'open:8',
					'Different meaning…': 'menu:save:12.3.7',
				},
			})
		})

		it('leaves Open card out when the seen match has no card', () => {
			expect(first({ history: [seenMatch(null)] })).toMatchObject({
				items: ['Save as repeat', 'Different meaning…'],
			})
		})

		it('treats a known term without a shown note as seen', () => {
			expect(
				first({ history: [{ ...seenMatch(null), state: 'known', note: null }] }),
			).toMatchObject({
				prompt: 'Already seen: Kafka\nTechnology',
				items: ['Save as repeat', 'Different meaning…'],
			})
		})

		it('puts a saved match before the sense choice or seen match, like the web capture', () => {
			const senses = [
				{ sense: 'Streaming', categoryId: 12 },
				{ sense: 'Baseball', categoryId: 7 },
			]

			expect(
				first({
					suggestion: { ...suggestion, senses },
					history: [seenMatch(null), { ...seenMatch(null), state: 'saved', categoryId: 10 }],
				}),
			).toMatchObject({
				prompt: 'Save “Kafka” as',
				items: [
					'Language',
					'Technology',
					'Concept',
					'All categories…',
					'Research now…',
					'Private…',
				],
			})
		})

		it.each([
			['save', 'Save “Kafka” as'],
			['research', 'Research “Kafka” now as'],
			['private', 'Save “Kafka” privately as\nOnly the term goes to the engine'],
		] as const)('opens a ranked %s submenu and an owner-ordered full list', (mode, prompt) => {
			expect(
				shortcutCategories(captured(), categories, { kind: 'menu', mode, ids: [12, 3, 7] }),
			).toMatchObject({
				prompt,
				items:
					mode === 'save'
						? ['Technology', 'Concept', 'Other', 'All categories…', 'Research now…', 'Private…']
						: ['Technology', 'Concept', 'Other', 'All categories…'],
				steps: { Technology: `save:${mode}:12`, 'All categories…': `all:${mode}` },
			})
			expect(shortcutCategories(captured(), categories, { kind: 'all', mode })).toMatchObject({
				prompt,
				items: ['Concept', 'Other', 'Technology', 'Language'],
				steps: { Language: `save:${mode}:10` },
			})
		})

		it('keeps labels unique, including category names that match built-in actions', () => {
			expect(
				first({
					categories: [
						{ id: 1, name: 'Private…' },
						{ id: 2, name: 'Private…' },
						{ id: 3, name: '__proto__' },
					],
					suggestion: null,
				}),
			).toMatchObject({
				items: [
					'Private… (2)',
					'Private… (3)',
					'__proto__',
					'All categories…',
					'Research now…',
					'Private…',
				],
				steps: {
					'Private… (2)': 'save:save:1',
					'Private… (3)': 'save:save:2',
					'Private…': 'menu:private:1.2.3',
				},
			})
		})

		it('pairs displayed labels with unique keys even when dots map to existing characters', () => {
			const answer = first({
				categories: [
					{ id: 1, name: 'Node.js' },
					{ id: 2, name: 'Node·js' },
				],
				suggestion: null,
			})

			if (answer.kind !== 'menu') {
				throw new Error('Expected a category menu')
			}

			const keys = Object.keys(answer.steps)

			expect(answer.items.slice(0, 2)).toEqual(['Node.js', 'Node·js (2)'])
			expect(answer.steps).toMatchObject({ 'Node·js': 'save:save:1', 'Node·js (2)': 'save:save:2' })
			expect(keys.join(' ')).not.toContain('.')
			expect(answer.items.map(stepKey).toSorted()).toEqual(keys.toSorted())
		})

		it('returns the clipboard fallback for an empty or stale menu', () => {
			expect(first({ categories: [] })).toEqual({
				v: 1,
				kind: 'done',
				title: 'Not saved',
				body: 'Add a category in Settings. The text is on your clipboard.',
			})
			expect(
				shortcutCategories(captured(), categories, {
					kind: 'menu',
					mode: 'save',
					ids: [12, 404],
				}),
			).toEqual(staleShortcutStep)
		})
	})
})
