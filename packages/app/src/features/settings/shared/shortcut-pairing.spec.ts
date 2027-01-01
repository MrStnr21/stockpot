// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { describe, expect, it } from 'bun:test'

import { shortcutInstallUrl } from './links'
import { shortcutPairing } from './shortcut-pairing'

describe('Shortcut availability in Settings and onboarding', () => {
	const https = 'https://stockpot.example.test'
	const http = 'http://stockpot.example.test'
	const installUrl = 'https://www.icloud.com/shortcuts/example'

	it('stays unavailable before publication, with either scheme', () => {
		expect(shortcutPairing(https, null)).toEqual({ kind: 'unavailable' })
		expect(shortcutPairing(http, null)).toEqual({ kind: 'unavailable' })
	})

	it('publishes a bare iCloud link, with nothing of an instance in it', () => {
		expect(shortcutInstallUrl).toMatch(/^https:\/\/www\.icloud\.com\/shortcuts\/[\da-f]{32}$/u)
	})

	it('allows pairing after publication only for the configured HTTPS origin', () => {
		expect(shortcutPairing(http, installUrl)).toEqual({ kind: 'https-required' })
		expect(shortcutPairing(https, installUrl)).toEqual({ kind: 'ready', origin: https, installUrl })
	})
})
