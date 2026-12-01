// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { describe, expect, it } from 'bun:test'
import * as v from 'valibot'

import {
	advance,
	doneChecklist,
	onboardingFormSchema,
	onboardingStateSchema,
	onboardingSteps,
	stepNumber,
} from './onboarding'

describe('onboarding', () => {
	describe('stepNumber', () => {
		it('numbers the stored steps after the account step and leaves done without one', () => {
			expect(onboardingSteps.map((step) => stepNumber(step))).toEqual([2, 3, 4, 5, null])
		})
	})

	describe('onboardingStateSchema', () => {
		it('takes a stored state with answers and a finish time', () => {
			const state = {
				step: 'done',
				home: 'done',
				notifications: 'skipped',
				shortcut: 'skipped',
				finishedAt: '2026-12-01T08:00:00.000Z',
			} as const

			expect(v.parse(onboardingStateSchema, state)).toEqual(state)
		})

		it.each([
			['an unknown step', { step: 'account', finishedAt: null }],
			['an unknown answer', { step: 'home', home: 'later', finishedAt: null }],
			['an unknown key', { step: 'home', finishedAt: null, extra: true }],
			['a finish time that is not a timestamp', { step: 'done', finishedAt: 'yesterday' }],
			['no finish time', { step: 'engine' }],
		])('refuses %s', (_name, state) => {
			expect(v.is(onboardingStateSchema, state)).toBe(false)
		})
	})

	describe('onboardingFormSchema', () => {
		it('takes a step and a choice', () => {
			expect(v.is(onboardingFormSchema, { step: 'home', choice: 'skip' })).toBe(true)
		})

		it.each([
			{ step: 'account', choice: 'done' },
			{ step: 'home', choice: 'skipped' },
			{ step: 'home' },
		])('refuses %p', (form) => {
			expect(v.is(onboardingFormSchema, form)).toBe(false)
		})
	})

	describe('advance', () => {
		const now = new Date('2026-12-01T08:00:00Z')

		it('moves from the engine to home on skip and records nothing', () => {
			expect(
				advance({ step: 'engine', finishedAt: null }, { step: 'engine', choice: 'skip' }, now),
			).toEqual({ step: 'home', finishedAt: null })
		})

		it('moves from the engine to home on done and records nothing', () => {
			expect(
				advance({ step: 'engine', finishedAt: null }, { step: 'engine', choice: 'done' }, now),
			).toEqual({ step: 'home', finishedAt: null })
		})

		it('records home as done and moves to notifications', () => {
			expect(
				advance({ step: 'home', finishedAt: null }, { step: 'home', choice: 'done' }, now),
			).toEqual({
				step: 'notifications',
				home: 'done',
				finishedAt: null,
			})
		})

		it('records home as skipped and moves to notifications', () => {
			expect(
				advance({ step: 'home', finishedAt: null }, { step: 'home', choice: 'skip' }, now),
			).toEqual({
				step: 'notifications',
				home: 'skipped',
				finishedAt: null,
			})
		})

		it('records notifications as done and moves to shortcut', () => {
			expect(
				advance(
					{ step: 'notifications', finishedAt: null },
					{ step: 'notifications', choice: 'done' },
					now,
				),
			).toEqual({ step: 'shortcut', notifications: 'done', finishedAt: null })
		})

		it('records notifications as skipped and moves to shortcut', () => {
			expect(
				advance(
					{ step: 'notifications', finishedAt: null },
					{ step: 'notifications', choice: 'skip' },
					now,
				),
			).toEqual({ step: 'shortcut', notifications: 'skipped', finishedAt: null })
		})

		it('records shortcut as skipped and moves to done', () => {
			expect(
				advance({ step: 'shortcut', finishedAt: null }, { step: 'shortcut', choice: 'skip' }, now),
			).toEqual({ step: 'done', shortcut: 'skipped', finishedAt: null })
		})

		it('records shortcut as done and moves to done', () => {
			expect(
				advance({ step: 'shortcut', finishedAt: null }, { step: 'shortcut', choice: 'done' }, now),
			).toEqual({ step: 'done', shortcut: 'done', finishedAt: null })
		})

		it('finishes on the done step with the finish time', () => {
			expect(
				advance({ step: 'done', finishedAt: null }, { step: 'done', choice: 'done' }, now),
			).toEqual({ step: 'done', finishedAt: now.toISOString() })
		})

		it('finishes on the done step with the finish time even on skip', () => {
			expect(
				advance({ step: 'done', finishedAt: null }, { step: 'done', choice: 'skip' }, now),
			).toEqual({ step: 'done', finishedAt: now.toISOString() })
		})

		it('keeps the later step when a stale engine step is posted', () => {
			expect(
				advance({ step: 'shortcut', finishedAt: null }, { step: 'engine', choice: 'skip' }, now),
			).toEqual({ step: 'shortcut', finishedAt: null })
		})

		it('records a stale home skip without moving back from shortcut', () => {
			expect(
				advance(
					{ step: 'shortcut', home: 'done', finishedAt: null },
					{ step: 'home', choice: 'skip' },
					now,
				),
			).toEqual({ step: 'shortcut', home: 'skipped', finishedAt: null })
		})

		it('records notifications as done when posted from the engine step', () => {
			expect(
				advance(
					{ step: 'engine', finishedAt: null },
					{ step: 'notifications', choice: 'done' },
					now,
				),
			).toEqual({ step: 'shortcut', notifications: 'done', finishedAt: null })
		})

		it('returns the same finished state unchanged', () => {
			const state = {
				step: 'done',
				home: 'done',
				finishedAt: '2026-11-30T08:00:00.000Z',
			} as const

			expect(advance(state, { step: 'home', choice: 'skip' }, now)).toBe(state)
		})
	})

	describe('doneChecklist', () => {
		const pending = { step: 'done', finishedAt: null } as const

		it('lists every step skipped when only the account is set up', () => {
			expect(doneChecklist({ state: pending, gemini: 'not_set_up' })).toEqual([
				{ id: 'account', ok: true },
				{ id: 'geminiSkipped', ok: false },
				{ id: 'homeSkipped', ok: false },
				{ id: 'notificationsOff', ok: false },
				{ id: 'shortcutSkipped', ok: false },
			])
		})

		it('shows the Gemini key as needing attention when it was rejected', () => {
			expect(doneChecklist({ state: pending, gemini: 'key_rejected' }).at(1)).toEqual({
				id: 'geminiAttention',
				ok: false,
			})
		})

		it('shows the Gemini key as needing attention when it is failing', () => {
			expect(doneChecklist({ state: pending, gemini: 'failing' }).at(1)).toEqual({
				id: 'geminiAttention',
				ok: false,
			})
		})

		it('shows Gemini as connected when it is working', () => {
			expect(doneChecklist({ state: pending, gemini: 'working' }).at(1)).toEqual({
				id: 'geminiConnected',
				ok: true,
			})
		})

		it('shows Gemini as connected when it is limited', () => {
			expect(doneChecklist({ state: pending, gemini: 'limited' }).at(1)).toEqual({
				id: 'geminiConnected',
				ok: true,
			})
		})

		it('shows Gemini as connected when it is untested', () => {
			expect(doneChecklist({ state: pending, gemini: 'untested' }).at(1)).toEqual({
				id: 'geminiConnected',
				ok: true,
			})
		})

		it('shows home as done when the owner did it', () => {
			expect(
				doneChecklist({ state: { ...pending, home: 'done' }, gemini: 'not_set_up' }).at(2),
			).toEqual({ id: 'homeDone', ok: true })
		})

		it('shows home as skipped when the owner skipped it', () => {
			expect(
				doneChecklist({ state: { ...pending, home: 'skipped' }, gemini: 'not_set_up' }).at(2),
			).toEqual({ id: 'homeSkipped', ok: false })
		})

		it('shows notifications as on when the owner turned them on', () => {
			expect(
				doneChecklist({ state: { ...pending, notifications: 'done' }, gemini: 'not_set_up' }).at(3),
			).toEqual({ id: 'notificationsOn', ok: true })
		})

		it('shows notifications as off when the owner skipped them', () => {
			expect(
				doneChecklist({ state: { ...pending, notifications: 'skipped' }, gemini: 'not_set_up' }).at(
					3,
				),
			).toEqual({ id: 'notificationsOff', ok: false })
		})

		it('shows the shortcut as installed when the owner installed it', () => {
			expect(
				doneChecklist({ state: { ...pending, shortcut: 'done' }, gemini: 'not_set_up' }).at(4),
			).toEqual({ id: 'shortcutInstalled', ok: true })
		})

		it('shows the shortcut as skipped when the owner skipped it', () => {
			expect(
				doneChecklist({ state: { ...pending, shortcut: 'skipped' }, gemini: 'not_set_up' }).at(4),
			).toEqual({ id: 'shortcutSkipped', ok: false })
		})
	})
})
