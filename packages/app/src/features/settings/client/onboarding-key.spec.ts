// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { beforeEach, describe, expect, it, mock } from 'bun:test'
import { faker } from '@faker-js/faker'
import { publicSettingsFactory } from '#tests/factories/settings'
import { SettingsFetch } from '#tests/setup/settings-fetch'

import { en } from '#/lib/i18n/en'

import type { EngineTestResult, PublicSettings } from '../shared/types'
import { EngineTester } from './engine-tester.svelte'
import { OnboardingKey, type EngineState } from './onboarding-key.svelte'
import { createSettingsApi } from './settings-api'

function withGeminiKey(apiKey: 'set' | 'not set'): PublicSettings {
	const settings = publicSettingsFactory.build()

	return {
		...settings,
		engines: { ...settings.engines, gemini: { ...settings.engines.gemini, apiKey } },
	}
}

const testedAt = '2026-12-01T08:00:00.000Z'

const outcomes = {
	ok: { engine: 'gemini', testedAt, outcome: 'ok', elapsedMs: 900, model: null },
	rate_limited: { engine: 'gemini', testedAt, outcome: 'rate_limited', resetsAt: testedAt },
	invalid: { engine: 'gemini', testedAt, outcome: 'invalid' },
	auth: { engine: 'gemini', testedAt, outcome: 'auth' },
	timeout: { engine: 'gemini', testedAt, outcome: 'timeout' },
	error: { engine: 'gemini', testedAt, outcome: 'error' },
} as const satisfies Record<EngineTestResult['outcome'], EngineTestResult>

function saveKey(apiKey: string | null) {
	return { url: '/api/settings', method: 'PATCH', body: { engines: { gemini: { apiKey } } } }
}

const testGemini = { url: '/api/engines/gemini/test', method: 'POST', body: null }

describe('OnboardingKey', () => {
	let requests: SettingsFetch
	let tester: EngineTester
	let advance: ReturnType<typeof mock<() => Promise<void>>>
	let typed: string

	function onboardingKey(keySaved = false, geminiState: EngineState = 'not_set_up') {
		const api = createSettingsApi({ fetch: requests.fetch, signIn: mock<() => void>() })

		tester = new EngineTester({ api })

		return new OnboardingKey({
			api,
			tester,
			keySaved,
			geminiState,
			strings: { engine: en.onboarding.engine, settings: en.settings },
			locale: 'en',
			timeZone: 'Europe/Berlin',
			advance,
		})
	}

	/** Everything the island can show, as one string. */
	function shown(key: OnboardingKey): string {
		const { value, keySaved, geminiState, busy, note, rejected, retry, leaving, label } = key

		return JSON.stringify({
			value,
			keySaved,
			geminiState,
			busy,
			note,
			rejected,
			retry,
			leaving,
			label,
			slots: tester.slots,
		})
	}

	beforeEach(() => {
		requests = new SettingsFetch()
		advance = mock<() => Promise<void>>()
		typed = `AIza${faker.string.alphanumeric(35)}`
	})

	describe('with a pasted key', () => {
		let key: OnboardingKey

		beforeEach(() => {
			key = onboardingKey()
			key.value = `  ${typed}  `
		})

		it('empties the field before the save answers, then saves the trimmed key and tests it', async () => {
			requests.answer(withGeminiKey('set')).answer(outcomes.ok)

			const pressing = key.press()

			expect(key.value).toBe('')
			expect(key.busy).toBe(true)

			await pressing

			expect(requests.calls).toEqual([saveKey(typed), testGemini])
		})

		it.each(['ok', 'rate_limited', 'invalid'] as const)(
			'moves on once when the test ends %s',
			async (outcome) => {
				requests.answer(withGeminiKey('set')).answer(outcomes[outcome])

				await key.press()

				expect(advance).toHaveBeenCalledTimes(1)
				expect(key).toMatchObject({ keySaved: true, waiting: true })
			},
		)

		it('clears a key Google rejects and asks for a new one', async () => {
			requests.answer(withGeminiKey('set')).answer(outcomes.auth).answer(withGeminiKey('not set'))

			await key.press()

			expect(requests.calls).toEqual([saveKey(typed), testGemini, saveKey(null)])
			expect(key).toMatchObject({
				keySaved: false,
				geminiState: 'not_set_up',
				rejected: true,
				note: { text: en.onboarding.engine.rejected, tone: 'error' },
				label: en.onboarding.engine.tryAgain,
				canContinue: false,
			})
			expect(advance).not.toHaveBeenCalled()
			expect(shown(key)).not.toContain(typed)
		})

		it.each(['timeout', 'error'] as const)(
			'keeps the key after a test that ends %s and tests again on the next press',
			async (outcome) => {
				requests.answer(withGeminiKey('set')).answer(outcomes[outcome]).answer(outcomes.ok)

				await key.press()

				expect(key).toMatchObject({
					keySaved: true,
					retry: true,
					label: en.onboarding.engine.tryAgain,
					note: { text: en.settings.testOutcome[outcome], tone: 'info' },
					canContinue: true,
				})
				expect(advance).not.toHaveBeenCalled()

				await key.press()

				expect(requests.calls).toEqual([saveKey(typed), testGemini, testGemini])
				expect(advance).toHaveBeenCalledTimes(1)
			},
		)

		it('shows why a test could not run and lets the owner press again', async () => {
			requests.answer(withGeminiKey('set')).refuse(409, 'test_running')

			await key.press()

			expect(key).toMatchObject({
				note: { text: en.settings.testOutcome.running, tone: 'info' },
				busy: false,
				canContinue: true,
			})
			expect(advance).not.toHaveBeenCalled()
		})

		it('shows the wait after a test that came too soon', async () => {
			requests
				.answer(withGeminiKey('set'))
				.answer({ error: { code: 'too_soon', message: 'Refused.' } }, 429, { 'retry-after': '30' })

			await key.press()

			expect(key.note).toEqual({
				text: en.settings.testOutcome.tooSoon.replaceAll('{seconds}', '30'),
				tone: 'info',
			})
			expect(key.canContinue).toBe(true)
		})

		it('shows the server’s reason for refusing a key and does not test', async () => {
			requests.refuse(400, 'invalid_body', {
				issues: ['engines.gemini.apiKey: Use a key of 1 to 4096 characters, or null'],
			})

			await key.press()

			expect(key).toMatchObject({
				value: '',
				keySaved: false,
				note: { text: 'Use a key of 1 to 4096 characters, or null', tone: 'error' },
			})
			expect(requests.calls).toHaveLength(1)
		})

		it('empties the field after a failed save and keeps the key out of what it shows', async () => {
			requests.fail()

			await key.press()

			expect(key).toMatchObject({
				value: '',
				busy: false,
				note: { text: en.settings.errors.saveFailed, tone: 'error' },
			})
			expect(requests.calls).toHaveLength(1)
			expect(shown(key)).not.toContain(typed)
		})
	})

	describe('with an empty field', () => {
		it.each(['working', 'limited'] as const)(
			'moves on without a request when the saved key is %s',
			async (state) => {
				const key = onboardingKey(true, state)

				await key.press()

				expect(requests.calls).toEqual([])
				expect(advance).toHaveBeenCalledTimes(1)
			},
		)

		it.each(['untested', 'failing', 'key_rejected'] as const)(
			'only tests a saved key that is %s',
			async (state) => {
				const key = onboardingKey(true, state)

				requests.answer(outcomes.ok)

				await key.press()

				expect(requests.calls).toEqual([testGemini])
				expect(advance).toHaveBeenCalledTimes(1)
			},
		)

		it('cannot continue without a key', async () => {
			const key = onboardingKey()

			expect(key.canContinue).toBe(false)

			await key.press()

			expect(requests.calls).toEqual([])
			expect(advance).not.toHaveBeenCalled()
		})
	})

	describe('paste', () => {
		it('fills the field from the clipboard', async () => {
			const key = onboardingKey()

			await key.paste(async () => typed)

			expect(key.value).toBe(typed)
		})

		it('leaves the field as it was when the clipboard refuses', async () => {
			const key = onboardingKey()

			await key.paste(async () => {
				throw new DOMException('Denied', 'NotAllowedError')
			})

			expect(key.value).toBe('')
		})
	})
})
