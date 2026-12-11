// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { describe, expect, it } from 'bun:test'

import { en } from '#/lib/i18n/en'
import { ru } from '#/lib/i18n/ru'

import type { EngineOverview, EngineTestResult } from '../shared/types'
import { engineBadge, engineState, testResultLine } from './engine-view'

const overview: EngineOverview = {
	id: 'agent-command',
	state: 'key_rejected',
	configured: true,
	lastCallAt: null,
	lastOutcome: 'auth',
	today: { suggestions: 0, cards: 0 },
}

const auth: EngineTestResult = {
	engine: 'agent-command',
	testedAt: '2026-11-20T08:00:00.000Z',
	outcome: 'auth',
}

const messages = [
	{
		locale: 'en',
		strings: en.settings,
		label: 'Not signed in',
		line: 'The agent command isn’t signed in',
	},
	{
		locale: 'ru',
		strings: ru.settings,
		label: 'Вход не выполнен',
		line: 'Команда агента не вошла в аккаунт',
	},
]

describe('engine sign-in failure', () => {
	it.each(messages)('labels the loaded engine state in $locale', ({ locale, strings, label }) => {
		const context = { locale, timeZone: 'UTC' }
		const loaded = { id: overview.id, state: engineState(overview, null), result: null }

		expect(engineBadge(loaded, context, strings.engineState)).toEqual({ status: 'failed', label })
	})

	it.each(messages)(
		'labels the engine state after a test in $locale',
		({ locale, strings, label }) => {
			const context = { locale, timeZone: 'UTC' }

			const tested = {
				id: overview.id,
				state: engineState({ ...overview, state: 'working' }, auth),
				result: auth,
			}

			expect(engineBadge(tested, context, strings.engineState)).toEqual({ status: 'failed', label })
		},
	)

	it.each(messages)('describes the failed sign-in test in $locale', ({ locale, strings, line }) => {
		expect(testResultLine(auth, { locale, timeZone: 'UTC' }, strings.testOutcome)).toBe(line)
	})

	it('keeps the rejected-key wording for Gemini', () => {
		const result = { ...auth, engine: 'gemini' } as const
		const gemini = { id: result.engine, state: overview.state, result }
		const context = { locale: 'en', timeZone: 'UTC' }

		expect(engineBadge(gemini, context, en.settings.engineState)).toEqual({
			status: 'failed',
			label: 'Key rejected',
		})
		expect(testResultLine(result, context, en.settings.testOutcome)).toBe(
			'The provider rejected the key',
		)
		expect(testResultLine(result, { ...context, locale: 'ru' }, ru.settings.testOutcome)).toBe(
			'Провайдер отклонил ключ',
		)
	})
})
