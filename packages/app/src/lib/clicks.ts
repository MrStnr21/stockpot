// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

/** The parts of a click that decide whether the browser keeps it. */
export interface LinkClick {
	readonly button: number
	readonly metaKey: boolean
	readonly ctrlKey: boolean
	readonly shiftKey: boolean
	readonly altKey: boolean
}

/** A primary click without a modifier key; any other is left to the browser. */
export function isPlainClick(click: LinkClick): boolean {
	const modified = click.metaKey || click.ctrlKey || click.shiftKey || click.altKey

	return click.button === 0 && !modified
}
