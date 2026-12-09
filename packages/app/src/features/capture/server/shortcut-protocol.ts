// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

export const maxShortcutInputLength = 12_000

const maxTextLength = 1000

const maxContextLength = 4000

const maxStepLength = 120

const rowId = /^[1-9]\d{0,14}$/u

const rowIds = /^[1-9]\d{0,14}(?:\.[1-9]\d{0,14})*$/u

export type Mode = 'save' | 'research' | 'private'

export type MenuStep =
	| { readonly kind: 'menu'; readonly mode: Mode; readonly ids: readonly number[] }
	| { readonly kind: 'all'; readonly mode: Mode }

export type ShortcutStep =
	| MenuStep
	| { readonly kind: 'save'; readonly mode: Mode; readonly id: number }
	| { readonly kind: 'repeat'; readonly id: number }
	| { readonly kind: 'open'; readonly id: number }

export interface ShortcutCapture {
	readonly text: string
	readonly context: string | null
	readonly url: string | null
	readonly source: 'shortcut'
	readonly truncated: boolean
}

export function cutText(text: string, max: number): string {
	// Keep the same UTF-16 limits as the note fields without cutting a surrogate pair in half.
	return text.slice(0, max).replace(/[\uD800-\uDBFF]$/u, '')
}

/** Shortcuts interprets dots in dictionary lookups as key paths. */
export function stepKey(label: string): string {
	return label.replaceAll('.', '·')
}

function webUrl(value: string | null): string | null {
	const url = value?.trim() ?? ''
	const parsed = URL.parse(url)

	return parsed?.protocol === 'http:' || parsed?.protocol === 'https:' ? url : null
}

export function shortcutCapture(input: string, url: string | null): ShortcutCapture | null {
	const link = webUrl(url)
	const content = input.trim().toWellFormed() || link

	if (content === null || content.length > maxShortcutInputLength) {
		return null
	}

	const text = cutText(content, maxTextLength)
	const remainder = content.slice(text.length)
	const context = cutText(remainder, maxContextLength)

	return {
		text,
		context: context || null,
		url: link,
		source: 'shortcut',
		truncated: context.length < remainder.length,
	}
}

function isMode(mode: string | undefined): mode is Mode {
	return mode === 'save' || mode === 'research' || mode === 'private'
}

/** Null opens the first menu. Undefined is malformed and rejected before any database work. */
export function parseShortcutStep(value: string | null): ShortcutStep | null | undefined {
	if (value === null || value === 'null') {
		return null
	}

	const parts = value.split(':')
	const [kind, choice, ids] = [parts[0], parts.at(1), parts.at(2)]

	if (value.length > maxStepLength || parts.length > 3) {
		return undefined
	}

	if ((kind === 'repeat' || kind === 'open') && choice !== undefined && ids === undefined) {
		return rowId.test(choice) ? { kind, id: Number(choice) } : undefined
	}

	if (!isMode(choice)) {
		return undefined
	}

	if (kind === 'all' && ids === undefined) {
		return { kind, mode: choice }
	}

	if (ids !== undefined) {
		if (kind === 'save' && rowId.test(ids)) {
			return { kind, mode: choice, id: Number(ids) }
		}

		if (kind === 'menu' && rowIds.test(ids)) {
			return { kind, mode: choice, ids: ids.split('.').map(Number) }
		}
	}

	return undefined
}
