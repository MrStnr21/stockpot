// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

/*
 * Hands a card's text to the device, only ever from the owner's tap: the browser's share sheet, or
 * the clipboard. Nothing here talks to a server.
 */
import type { CardMessages } from '#/lib/i18n/card-en'

import type { CardToast } from './card-toasts.svelte'

/** What this needs of the browser, so that a spec can stand in for it. */
export interface ShareDevice {
	readonly share?: (data: ShareData) => Promise<void>
	readonly canShare?: (data: ShareData) => boolean
	readonly clipboard?: Pick<Clipboard, 'writeText'>
	/** Copies without the clipboard API, which a page on plain HTTP does not have. */
	readonly copySelection: (text: string) => boolean
}

export interface SharedCard {
	readonly title: string
	readonly text: string
}

export type ShareOutcome =
	/** The share sheet took the text; it gives its own feedback. */
	| 'shared'
	/** The owner closed the share sheet. */
	| 'dismissed'
	| 'copied'
	/** The share sheet failed, and the text is on the clipboard instead. */
	| 'copiedInstead'
	| 'copyFailed'
	| 'shareFailed'

/** Selects the text in a field of its own and copies it; the focus goes back to where it was. */
function copySelection(text: string): boolean {
	const focused = document.activeElement
	const field = document.createElement('textarea')

	field.value = text
	field.readOnly = true
	field.setAttribute('aria-hidden', 'true')
	field.className = 'fixed top-0 left-0 size-px opacity-0'
	// An open modal dialog makes the rest of the page inert, and an inert field takes no selection.
	;(document.querySelector('dialog[open]') ?? document.body).append(field)

	try {
		field.focus({ preventScroll: true })
		field.select()
		// Safari on iOS selects nothing in a read-only field with `select()` alone.
		field.setSelectionRange(0, text.length)

		// oxlint-disable-next-line typescript/no-deprecated -- The only way to copy on plain HTTP.
		return document.execCommand('copy')
	} catch {
		return false
	} finally {
		field.remove()

		if (focused instanceof HTMLElement) {
			focused.focus({ preventScroll: true })
		}
	}
}

/** The browser's own share sheet and clipboard. */
export function browserDevice(): ShareDevice {
	const { navigator } = globalThis

	// All three are typed as always there, but only a secure page has them.
	return {
		...('share' in navigator && {
			share: async (data: ShareData) => navigator.share(data),
		}),
		...('canShare' in navigator && {
			canShare: (data: ShareData) => navigator.canShare(data),
		}),
		...('clipboard' in navigator && { clipboard: navigator.clipboard }),
		copySelection,
	}
}

/** Whether the device has a share sheet that takes text. */
export function canShareText(device: ShareDevice): boolean {
	return device.share !== undefined && (device.canShare?.({ title: '', text: 'text' }) ?? true)
}

async function copied(device: ShareDevice, text: string): Promise<boolean> {
	if (device.clipboard !== undefined) {
		try {
			await device.clipboard.writeText(text)

			return true
		} catch {
			// Refused, such as by a permission: the selection may still be allowed.
		}
	}

	return device.copySelection(text)
}

export async function copyCard(device: ShareDevice, { text }: SharedCard): Promise<ShareOutcome> {
	return (await copied(device, text)) ? 'copied' : 'copyFailed'
}

/** Opens the share sheet; when that fails, the text goes to the clipboard. */
export async function shareCard(device: ShareDevice, card: SharedCard): Promise<ShareOutcome> {
	if (device.share !== undefined) {
		try {
			// No `url`: it would give away this server's address.
			await device.share({ title: card.title, text: card.text })

			return 'shared'
		} catch (error) {
			if (error instanceof DOMException && error.name === 'AbortError') {
				return 'dismissed'
			}
		}
	}

	return (await copied(device, card.text)) ? 'copiedInstead' : 'shareFailed'
}

/** What the card says after it, or `null` when the device has said it already. */
export function shareToast(
	outcome: ShareOutcome,
	strings: CardMessages,
): Pick<CardToast, 'title' | 'tone'> | null {
	switch (outcome) {
		case 'copied': {
			return { title: strings.copiedToast, tone: 'default' }
		}

		case 'copiedInstead': {
			return { title: strings.copiedInsteadToast, tone: 'default' }
		}

		case 'copyFailed': {
			return { title: strings.copyFailedToast, tone: 'error' }
		}

		case 'shareFailed': {
			return { title: strings.shareFailedToast, tone: 'error' }
		}

		case 'shared':
		case 'dismissed': {
			return null
		}

		default: {
			throw new Error('Sharing ended in a way the card does not know.')
		}
	}
}
