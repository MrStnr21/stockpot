// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import type { OnboardingMessages } from '#/lib/i18n/onboarding-en'
import type { SettingsMessages } from '#/lib/i18n/settings-en'

import type { EngineOverview, EngineTestResult } from '../shared/types'
import { issueMessage } from './digest-view'
import { testNoticeText, type EngineTester } from './engine-tester.svelte'
import { testResultLine, testState } from './engine-view'
import type { SettingsApi } from './settings-api'

export type EngineState = EngineOverview['state']

export interface OnboardingKeyStrings {
	readonly engine: OnboardingMessages['engine']
	readonly settings: Pick<SettingsMessages, 'testOutcome' | 'engineState' | 'errors'>
}

export interface OnboardingKeyOptions {
	readonly api: Pick<SettingsApi, 'patchSettings' | 'testEngine'>
	readonly tester: EngineTester
	/** Whether a Gemini key is saved: the page never knows the key itself. */
	readonly keySaved: boolean
	readonly geminiState: EngineState
	readonly strings: OnboardingKeyStrings
	readonly locale: string
	readonly timeZone: string
	/** Moves the first run on, by submitting the page's form. */
	readonly advance: () => Promise<void>
}

/** The line under the field: an error is announced at once, anything else politely. */
export interface KeyNote {
	readonly text: string
	readonly tone: 'error' | 'info'
}

// A test that ended in one of these reached Google with a key it accepted.
const accepted = new Set<EngineTestResult['outcome']>(['ok', 'rate_limited', 'invalid'])

/**
 * The first run's Gemini key (DES-5 390-02/03): Continue saves a pasted key and tests it; a key
 * Google accepts moves the run on, and one it rejects is cleared on the server at once. A typed key
 * lives in `value` until Continue, which empties the field before the request; it never goes to a
 * URL, storage, a note or the log.
 */
export class OnboardingKey {
	public value = $state('')

	public keySaved: boolean

	public geminiState: EngineState

	/** Saving or testing. */
	public busy = $state(false)

	public note = $state<KeyNote | null>(null)

	/** Google refused the last key: the field shows the error until a new key is tried. */
	public rejected = $state(false)

	/** The last press did not get through, so the button reads "Try again". */
	public retry = $state(false)

	/** The run moved on and the page is leaving: no second press. */
	public leaving = $state(false)

	readonly #options: OnboardingKeyOptions

	public constructor(options: OnboardingKeyOptions) {
		this.keySaved = $state(options.keySaved)
		this.geminiState = $state(options.geminiState)
		this.#options = options
	}

	/** Whether there is a key to try: a pasted one or the saved one. */
	public get canContinue(): boolean {
		return this.value.trim() !== '' || this.keySaved
	}

	/** Saving, testing, or on the way to the next step: a press does nothing. */
	public get waiting(): boolean {
		return this.busy || this.leaving
	}

	public get label(): string {
		const { engine } = this.#options.strings

		return this.retry ? engine.tryAgain : engine.continue
	}

	/** Fills the field from the clipboard; a refusal or an empty clipboard changes nothing. */
	public async paste(read: () => Promise<string>): Promise<void> {
		try {
			const text = await read()

			if (text.trim() !== '') {
				this.value = text
			}
		} catch {
			// The owner can still paste by hand.
		}
	}

	/** Continue or Try again. */
	public async press(): Promise<void> {
		if (this.waiting || !this.canContinue) {
			return
		}

		const apiKey = this.value.trim()

		// The field is emptied before the request, so the key is gone from the page whatever happens.
		this.value = ''

		if (apiKey === '' && (this.geminiState === 'working' || this.geminiState === 'limited')) {
			await this.#advance()

			return
		}

		this.busy = true
		this.note = null

		try {
			if (apiKey === '' || (await this.#save(apiKey))) {
				await this.#test()
			}
		} finally {
			this.busy = false
		}
	}

	async #save(apiKey: string): Promise<boolean> {
		const { api, strings } = this.#options
		const saved = await api.patchSettings({ engines: { gemini: { apiKey } } })

		if (saved.ok) {
			this.keySaved = saved.value.engines.gemini.apiKey === 'set'
			this.geminiState = 'untested'
			this.rejected = false

			return true
		}

		// A 401 already went to sign-in.
		if (saved.status === 400) {
			this.note = error(issueMessage(saved.issues) ?? strings.settings.errors.saveFailed)
		} else if (saved.status !== 401) {
			this.note = error(strings.settings.errors.saveFailed)
		}

		return false
	}

	async #test(): Promise<void> {
		const { tester, strings, locale, timeZone } = this.#options
		const before = tester.slot('gemini').result
		const notice = await tester.test('gemini')

		if (notice !== null) {
			this.note = { text: testNoticeText(notice, strings.settings), tone: 'info' }

			return
		}

		const { result } = tester.slot('gemini')

		// No new answer: a 401 went to sign-in.
		if (result === null || result === before) {
			return
		}

		this.geminiState = testState(result)

		if (accepted.has(result.outcome)) {
			await this.#advance()
		} else if (result.outcome === 'auth') {
			await this.#clearRejected()
		} else {
			this.retry = true
			this.note = {
				text: testResultLine(result, { locale, timeZone }, strings.settings.testOutcome),
				tone: 'info',
			}
		}
	}

	/** A key Google rejected is never left configured. */
	async #clearRejected(): Promise<void> {
		const cleared = await this.#options.api.patchSettings({ engines: { gemini: { apiKey: null } } })

		// If the clear fails, the key stays saved and the next press tests and clears it again.
		if (cleared.ok) {
			this.keySaved = cleared.value.engines.gemini.apiKey === 'set'
			this.geminiState = this.keySaved ? 'key_rejected' : 'not_set_up'
		}

		this.rejected = true
		this.retry = true
		this.note = error(this.#options.strings.engine.rejected)
	}

	async #advance() {
		this.leaving = true
		await this.#options.advance()
	}
}

function error(text: string): KeyNote {
	return { text, tone: 'error' }
}
