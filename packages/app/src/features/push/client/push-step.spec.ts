// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { describe, expect, it } from 'bun:test'

import { en } from '#/lib/i18n/en'

import { choiceAfterEnable, pushStepView, type PushStepStrings } from './push-step'

const strings: PushStepStrings = { push: en.push, labels: en.onboarding.notifications }

const { allow, continue: next, tryAgain, openFromHomeScreen } = strings.labels

describe('push-step', () => {
	describe('pushStepView', () => {
		it('shows a busy Allow and Not now while it looks at the browser or subscribes', () => {
			expect(pushStepView('working', strings)).toEqual({
				message: null,
				primary: { kind: 'enable', label: allow, busy: true },
				notNow: true,
			})
		})

		it('offers Allow and Not now while notifications are off', () => {
			expect(pushStepView('off', strings)).toEqual({
				message: null,
				primary: { kind: 'enable', label: allow, busy: false },
				notNow: true,
			})
		})

		it('says they are on and continues as done', () => {
			expect(pushStepView('on', strings)).toEqual({
				message: en.push.settingsOn,
				primary: { kind: 'submit', label: next, choice: 'done' },
				notNow: false,
			})
		})

		it('moves on as skipped after a denial, without asking again', () => {
			expect(pushStepView('blocked', strings)).toEqual({
				message: en.push.settingsBlocked,
				primary: { kind: 'submit', label: next, choice: 'skip' },
				notNow: false,
			})
		})

		it('offers Try again and Not now after a failure', () => {
			expect(pushStepView('failed', strings)).toEqual({
				message: en.push.settingsFailed,
				primary: { kind: 'enable', label: tryAgain, busy: false },
				notNow: true,
			})
		})

		it('sends Safari on iPhone to the Home Screen app with only Not now', () => {
			expect(pushStepView('needs-home-screen', strings)).toEqual({
				message: openFromHomeScreen,
				primary: null,
				notNow: true,
			})
		})

		it('continues as skipped in a browser without notifications', () => {
			expect(pushStepView('unsupported', strings)).toEqual({
				message: en.push.settingsUnsupported,
				primary: { kind: 'submit', label: next, choice: 'skip' },
				notNow: false,
			})
		})
	})

	describe('choiceAfterEnable', () => {
		it('finishes the step as done when notifications came on', () => {
			expect(choiceAfterEnable('on')).toBe('done')
		})

		it.each(['blocked', 'off', 'failed'] as const)(
			'stays on the step when the tap ends %s',
			(state) => {
				expect(choiceAfterEnable(state)).toBeNull()
			},
		)
	})
})
