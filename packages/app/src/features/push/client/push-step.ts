// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import type { Messages } from '#/lib/i18n/en'

import type { PushState } from './push-controller.svelte'

/** The first run's button names, from the onboarding catalog: the page passes them in. */
export interface PushStepLabels {
	readonly allow: string
	readonly notNow: string
	readonly continue: string
	readonly tryAgain: string
	readonly openFromHomeScreen: string
}

export interface PushStepStrings {
	readonly push: Pick<
		Messages['push'],
		'settingsOn' | 'settingsBlocked' | 'settingsFailed' | 'settingsUnsupported'
	>
	readonly labels: PushStepLabels
}

/** The first run's answer for this step, as the page's form posts it. */
export type PushStepChoice = 'done' | 'skip'

/** The primary button: ask for the permission from the tap, or post the step. */
export type PushStepPrimary =
	| { readonly kind: 'enable'; readonly label: string; readonly busy: boolean }
	| { readonly kind: 'submit'; readonly label: string; readonly choice: PushStepChoice }

/** What the notifications step's foot shows (DES-5 390-05). */
export interface PushStepView {
	/** Above the buttons, announced politely; `null` when the board's text says enough. */
	readonly message: string | null
	readonly primary: PushStepPrimary | null
	/** The ghost "Not now", which posts `skip`. */
	readonly notNow: boolean
}

/**
 * The step's foot by push state. A denial, now or before, is final here: the owner moves on and
 * Settings › App keeps the toggle, so the step never asks twice.
 */
export function pushStepView(state: PushState, { push, labels }: PushStepStrings): PushStepView {
	const views: Record<PushState, PushStepView> = {
		working: {
			message: null,
			primary: { kind: 'enable', label: labels.allow, busy: true },
			notNow: true,
		},
		off: {
			message: null,
			primary: { kind: 'enable', label: labels.allow, busy: false },
			notNow: true,
		},
		on: {
			message: push.settingsOn,
			primary: { kind: 'submit', label: labels.continue, choice: 'done' },
			notNow: false,
		},
		blocked: {
			message: push.settingsBlocked,
			primary: { kind: 'submit', label: labels.continue, choice: 'skip' },
			notNow: false,
		},
		failed: {
			message: push.settingsFailed,
			primary: { kind: 'enable', label: labels.tryAgain, busy: false },
			notNow: true,
		},
		'needs-home-screen': { message: labels.openFromHomeScreen, primary: null, notNow: true },
		unsupported: {
			message: push.settingsUnsupported,
			primary: { kind: 'submit', label: labels.continue, choice: 'skip' },
			notNow: false,
		},
	}

	return views[state]
}

/** After the tap on Allow: notifications that came on finish the step at once. */
export function choiceAfterEnable(state: PushState): PushStepChoice | null {
	return state === 'on' ? 'done' : null
}
