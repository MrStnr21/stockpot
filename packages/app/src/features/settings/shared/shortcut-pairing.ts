// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

export type ShortcutPairing =
	| { readonly kind: 'unavailable' | 'https-required' }
	| { readonly kind: 'ready'; readonly origin: string; readonly installUrl: string }

export const shortcutPairingPath = '/settings/devices/new?for=shortcut'

export const tailscaleGuideUrl =
	'https://github.com/MrStnr21/stockpot/blob/main/docs/install/tailscale.md'

/** Pass the configured origin, already validated and normalized by the server. */
export function shortcutPairing(publicOrigin: string, installUrl: string | null): ShortcutPairing {
	if (installUrl === null) {
		return { kind: 'unavailable' }
	}

	if (!publicOrigin.startsWith('https://')) {
		return { kind: 'https-required' }
	}

	return { kind: 'ready', origin: publicOrigin, installUrl }
}

/**
 * The address the Shortcut will call: the one this page is open at, when it is HTTPS, so a phone that
 * reaches the instance over the LAN does not get the tailnet name it cannot open. Pass the browser's
 * own `location.origin`, never an address from a request header: the browser has checked its
 * certificate, and its session has just created the device there. Over plain HTTP, such as localhost
 * on the server, the configured origin stands.
 */
export function setupOrigin(configuredOrigin: string, pageOrigin: string): string {
	return pageOrigin.startsWith('https://') ? pageOrigin : configuredOrigin
}
