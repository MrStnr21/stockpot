// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { describe, expect, it } from 'bun:test'

import {
	nextRowId,
	noteIdOfLink,
	noteLink,
	opensInPane,
	rowHref,
	withFilters,
	withNote,
} from './open-note'

const plain = { button: 0, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false }

describe('open note', () => {
	describe('opensInPane', () => {
		it('opens a plain primary click on a wide screen beside the list', () => {
			expect(opensInPane(plain, true)).toBe(true)
		})

		it('leaves a click on a narrow screen to the link', () => {
			expect(opensInPane(plain, false)).toBe(false)
		})

		it.each(['metaKey', 'ctrlKey', 'shiftKey', 'altKey'] as const)(
			'leaves a click with %s to the browser',
			(key) => {
				expect(opensInPane({ ...plain, [key]: true }, true)).toBe(false)
			},
		)

		it('leaves a middle click to the browser', () => {
			expect(opensInPane({ ...plain, button: 1 }, true)).toBe(false)
		})
	})

	describe('nextRowId', () => {
		const ids = [8, 5, 3]

		it('moves down and up in the order the rows are drawn', () => {
			expect([nextRowId(ids, 5, 'ArrowDown'), nextRowId(ids, 5, 'ArrowUp')]).toEqual([3, 8])
		})

		it('stays put at either end', () => {
			expect([nextRowId(ids, 3, 'ArrowDown'), nextRowId(ids, 8, 'ArrowUp')]).toEqual([null, null])
		})

		it('does nothing from a row that is not in the list, or for another key', () => {
			expect([nextRowId(ids, 4, 'ArrowDown'), nextRowId(ids, 5, 'ArrowLeft')]).toEqual([null, null])
		})
	})

	describe('withNote', () => {
		it('sets the note next to the filters and takes it out again', () => {
			expect(withNote('?status=ready&q=kafka', 7)).toBe('?status=ready&q=kafka&note=7')
			expect(withNote('?status=ready&note=7', 9)).toBe('?status=ready&note=9')
			expect(withNote('?note=7', null)).toBe('')
		})
	})

	describe('withFilters', () => {
		it('replaces the filters and keeps the open note and the way back to Base', () => {
			expect(withFilters('?status=read', '?status=ready&q=bun&note=7')).toBe('?status=read&note=7')
			expect(withFilters('?q=bun', '?from=base')).toBe('?q=bun&from=base')
			expect(withFilters('', '?status=ready')).toBe('')
		})
	})

	describe('rowHref', () => {
		it('leads to the pane on a wide screen and to the note’s page on a narrow one, with the filters', () => {
			expect(rowHref(7, '?q=bun', true)).toBe('/notes?q=bun&note=7')
			expect(rowHref(7, '?q=bun', false)).toBe('/notes/7?q=bun')
			expect(rowHref(7, '', false)).toBe('/notes/7')
		})
	})

	describe('noteLink', () => {
		it('links a Notes row to its note and a Base row back to Base', () => {
			expect([noteLink(42), noteLink(42, 'base')]).toEqual(['/notes/42', '/notes/42?from=base'])
		})
	})

	describe('noteIdOfLink', () => {
		it('reads the note of a row link', () => {
			expect(noteIdOfLink('/notes/42')).toBe(42)
		})

		it.each([
			null,
			'/notes',
			'/notes/0',
			'/notes/4x',
			'/today',
			'https://example.com/notes/4',
			'/notes/4?from=base',
		])('reads %p as no note', (href) => {
			expect(noteIdOfLink(href)).toBeNull()
		})
	})
})
