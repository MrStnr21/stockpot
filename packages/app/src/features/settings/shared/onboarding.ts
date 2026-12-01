// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

/*
 * The first run after the owner is created, as one stored step. Account is `/setup` (step 1 of 5),
 * so the stored steps start at the engine. A step only moves forward, so a stale tab cannot rewind it.
 */
import * as v from 'valibot'

import type { EngineOverview } from './types'

export const onboardingSteps = ['engine', 'home', 'notifications', 'shortcut', 'done'] as const

export type OnboardingStep = (typeof onboardingSteps)[number]

/** The steps whose answer the done step reports; the engine's is read from the settings instead. */
const recordedSteps = ['home', 'notifications', 'shortcut'] as const

type RecordedStep = (typeof recordedSteps)[number]

const choiceSchema = v.picklist(['done', 'skipped'])

export type OnboardingChoice = v.InferOutput<typeof choiceSchema>

const timestampSchema = v.pipe(v.string(), v.isoTimestamp())

export const onboardingStateSchema = v.strictObject({
	step: v.picklist(onboardingSteps),
	home: v.optional(choiceSchema),
	notifications: v.optional(choiceSchema),
	shortcut: v.optional(choiceSchema),
	finishedAt: v.nullable(timestampSchema),
})

export type OnboardingState = v.InferOutput<typeof onboardingStateSchema>

/** A step's form: which step the button belongs to and whether the owner did it or skipped it. */
export const onboardingFormSchema = v.object({
	step: v.picklist(onboardingSteps),
	choice: v.picklist(['done', 'skip']),
})

export type OnboardingForm = v.InferOutput<typeof onboardingFormSchema>

const stepNumbers = {
	engine: 2,
	home: 3,
	notifications: 4,
	shortcut: 5,
	done: null,
} as const satisfies Record<OnboardingStep, number | null>

/** The step's place in "Step n of 5", or `null` for the done step, which has no number. */
export function stepNumber(step: OnboardingStep): 2 | 3 | 4 | 5 | null {
	return stepNumbers[step]
}

function isRecorded(step: OnboardingStep): step is RecordedStep {
	return recordedSteps.some((recorded) => recorded === step)
}

function stepAfter(step: OnboardingStep): OnboardingStep {
	return onboardingSteps[Math.min(onboardingSteps.indexOf(step) + 1, onboardingSteps.length - 1)]
}

function laterStep(a: OnboardingStep, b: OnboardingStep): OnboardingStep {
	return onboardingSteps.indexOf(a) >= onboardingSteps.indexOf(b) ? a : b
}

/**
 * Applies a posted step: records the answer of the home, notifications and shortcut steps (the last
 * one wins), moves to the step after the posted one unless the stored step is already later, and
 * finishes on `done`. A finished state never changes.
 */
export function advance(state: OnboardingState, form: OnboardingForm, now: Date): OnboardingState {
	if (state.finishedAt !== null) {
		return state
	}

	const next: OnboardingState = { ...state, step: laterStep(state.step, stepAfter(form.step)) }

	if (isRecorded(form.step)) {
		next[form.step] = form.choice === 'done' ? 'done' : 'skipped'
	}

	if (form.step === 'done') {
		next.finishedAt = now.toISOString()
	}

	return next
}

/** A row of the done step: `id` names its line in the `onboarding.done` strings. */
export interface DoneRow {
	readonly id:
		| 'account'
		| 'geminiConnected'
		| 'geminiSkipped'
		| 'geminiAttention'
		| 'homeDone'
		| 'homeSkipped'
		| 'notificationsOn'
		| 'notificationsOff'
		| 'shortcutInstalled'
		| 'shortcutSkipped'
	readonly ok: boolean
}

export interface DoneChecklistInput {
	readonly state: OnboardingState
	readonly gemini: EngineOverview['state']
}

function geminiRow(gemini: EngineOverview['state']): DoneRow {
	if (gemini === 'not_set_up') {
		return { id: 'geminiSkipped', ok: false }
	}

	if (gemini === 'key_rejected' || gemini === 'failing') {
		return { id: 'geminiAttention', ok: false }
	}

	return { id: 'geminiConnected', ok: true }
}

/** What the first run set up and what it skipped, in the order of the steps. */
export function doneChecklist({ state, gemini }: DoneChecklistInput): DoneRow[] {
	return [
		{ id: 'account', ok: true },
		geminiRow(gemini),
		state.home === 'done' ? { id: 'homeDone', ok: true } : { id: 'homeSkipped', ok: false },
		state.notifications === 'done'
			? { id: 'notificationsOn', ok: true }
			: { id: 'notificationsOff', ok: false },
		state.shortcut === 'done'
			? { id: 'shortcutInstalled', ok: true }
			: { id: 'shortcutSkipped', ok: false },
	]
}
