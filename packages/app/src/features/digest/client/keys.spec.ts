// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { describe, expect, it } from 'bun:test'

import { rovingNoteId, todayKey } from './keys'

function key(pressed: string) {
	return {
		key: pressed,
		ctrlKey: false,
		metaKey: false,
		altKey: false,
		isComposing: false,
		target: null,
	}
}

describe('Today keys', () => {
	it('preserves focus when possible and falls back to the first open card', () => {
		expect(rovingNoteId([10, 20], 20)).toBe(20)
		expect(rovingNoteId([10, 20], 30)).toBe(10)
		expect(rovingNoteId([], 30)).toBeNull()
	})

	it('moves up or down within the open cards and stops at the ends', () => {
		expect(todayKey(key('ArrowUp'), 20, [10, 20, 30])).toEqual({ kind: 'focus', noteId: 10 })
		expect(todayKey(key('ArrowDown'), 20, [10, 20, 30])).toEqual({ kind: 'focus', noteId: 30 })
		expect(todayKey(key('ArrowDown'), 30, [10, 20, 30])).toBeNull()
		expect(todayKey(key('ArrowUp'), 10, [10, 20, 30])).toBeNull()
	})

	it('opens the focused card on Enter', () => {
		expect(todayKey(key('Enter'), 20, [10, 20])).toEqual({ kind: 'read', noteId: 20 })
	})

	it.each([
		['g', 'understood'],
		['D', 'deeper'],
		['s', 'kept'],
		['Backspace', 'dismissed'],
		['Delete', 'dismissed'],
	] as const)('maps %s to %s', (pressed, action) => {
		expect(todayKey(key(pressed), 10, [10, 20])).toEqual({ kind: 'act', noteId: 10, action })
	})

	it('ignores modified and composing keys, unknown keys, and closed cards', () => {
		expect(todayKey({ ...key('g'), ctrlKey: true }, 10, [10])).toBeNull()
		expect(todayKey({ ...key('g'), metaKey: true }, 10, [10])).toBeNull()
		expect(todayKey({ ...key('g'), altKey: true }, 10, [10])).toBeNull()
		expect(todayKey({ ...key('g'), isComposing: true }, 10, [10])).toBeNull()
		expect(todayKey(key('f'), 10, [10])).toBeNull()
		expect(todayKey(key('g'), 10, [20])).toBeNull()
	})
})
