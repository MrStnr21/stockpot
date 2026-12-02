// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import type { TodayAction } from '../shared/today'

export type TodayKeyIntent =
	| { readonly kind: 'focus' | 'read'; readonly noteId: number }
	| { readonly kind: 'act'; readonly noteId: number; readonly action: TodayAction }

const actionsByKey = new Map<string, TodayAction>([
	['g', 'understood'],
	['d', 'deeper'],
	['s', 'kept'],
	['Backspace', 'dismissed'],
	['Delete', 'dismissed'],
])

export function rovingNoteId(openIds: readonly number[], preferred: number | null): number | null {
	return preferred !== null && openIds.includes(preferred) ? preferred : (openIds[0] ?? null)
}

/** Bind on the focused article. The island handles focus, navigation and the action itself. */
export function todayKey(
	event: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'altKey' | 'isComposing' | 'target'>,
	noteId: number,
	openIds: readonly number[],
): TodayKeyIntent | null {
	const { key, target } = event

	if (
		event.ctrlKey ||
		event.metaKey ||
		event.altKey ||
		event.isComposing ||
		(target !== null &&
			typeof Element !== 'undefined' &&
			target instanceof Element &&
			target.closest('a, button, input, select, textarea, [contenteditable]') !== null)
	) {
		return null
	}

	const index = openIds.indexOf(noteId)

	if (index === -1) {
		return null
	}

	if (key === 'ArrowUp' || key === 'ArrowDown') {
		const next = index + (key === 'ArrowUp' ? -1 : 1)
		const nextId = next < 0 ? undefined : openIds.at(next)

		return nextId === undefined ? null : { kind: 'focus', noteId: nextId }
	}

	if (key === 'Enter') {
		return { kind: 'read', noteId }
	}

	const action = actionsByKey.get(key) ?? actionsByKey.get(key.toLowerCase())

	return action === undefined ? null : { kind: 'act', noteId, action }
}
