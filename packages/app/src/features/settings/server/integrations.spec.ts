// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { describe, expect, it } from 'bun:test'

import { telegramStatus } from './integrations'

const telegramBotToken = '123456:TEST-not-a-real-token-000000000000'

describe('telegramStatus', () => {
	it.each([
		['off', { telegramBotToken: null, telegramAllowedUsers: [] }],
		['setup', { telegramBotToken, telegramAllowedUsers: [] }],
		['configured', { telegramBotToken, telegramAllowedUsers: [101] }],
	] as const)('is %s for its environment', (status, environment) => {
		expect(telegramStatus(environment)).toBe(status)
	})
})
