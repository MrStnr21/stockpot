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
