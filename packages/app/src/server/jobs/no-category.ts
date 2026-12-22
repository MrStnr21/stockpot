// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

const message = 'No category is left to write the card in. Add one under Categories in Settings.'

/** Every category is deleted, so a card has neither instructions nor an engine route. */
export class NoCategoryError extends Error {
	public override readonly name = 'NoCategoryError'

	public constructor() {
		super(message)
	}
}

/** Whether a stored job error is this one. */
export function isNoCategoryMessage(text: string | null): boolean {
	return text === message
}
