// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { afterEach, beforeEach, describe, expect, it, spyOn } from 'bun:test'
import { createTestDb, type TestDb } from '#tests/setup/db'
import { eq } from 'drizzle-orm'

import { defaultSettings, readSettings, updateSettings } from '#/features/settings/server'
import { settings as settingsTable } from '#/server/db/schema/settings'
import { log } from '#/server/log'

import { advanceOnboarding, isOnboardingOpen, readOnboarding, startOnboarding } from './onboarding'

const started = new Date('2026-12-01T08:00:00Z')

const later = new Date('2026-12-01T08:05:00Z')

function storedRow(db: TestDb) {
	return db.select().from(settingsTable).where(eq(settingsTable.key, 'onboarding')).get()
}

describe('onboarding state', () => {
	let db: TestDb

	beforeEach(async () => {
		;({ db } = await createTestDb())
	})

	describe('without a row', () => {
		it('is closed, as for an owner from before the first run', () => {
			expect(readOnboarding(db)).toBeNull()
			expect(isOnboardingOpen(db)).toBe(false)
		})

		it('writes nothing when a step is posted', () => {
			expect(advanceOnboarding(db, { step: 'engine', choice: 'skip' }, later)).toBeNull()
			expect(storedRow(db)).toBeUndefined()
		})
	})

	describe('with an invalid row', () => {
		let warn: ReturnType<typeof spyOn<typeof log, 'warn'>>

		beforeEach(() => {
			warn = spyOn(log, 'warn').mockImplementation(() => {
				// The warning is asserted in place of writing to stderr.
			})
		})

		afterEach(() => {
			warn.mockRestore()
		})

		it.each([
			['an unknown step', { step: 'account', finishedAt: null }],
			['a value that is not an object', 'engine'],
		])('counts %s as closed and warns once, without the value', (_name, value) => {
			db.insert(settingsTable).values({ key: 'onboarding', value }).run()

			expect(isOnboardingOpen(db)).toBe(false)
			expect(warn.mock.calls).toEqual([['Onboarding state is invalid']])
		})
	})

	describe('startOnboarding', () => {
		it('opens the first run at the engine step', () => {
			startOnboarding(db, started)

			expect(isOnboardingOpen(db)).toBe(true)
			expect(readOnboarding(db)).toEqual({ step: 'engine', finishedAt: null })
		})

		it('replaces a finished run, so a new owner runs it again', () => {
			db.insert(settingsTable)
				.values({
					key: 'onboarding',
					value: { step: 'done', home: 'done', finishedAt: started.toISOString() },
				})
				.run()

			startOnboarding(db, later)

			expect(readOnboarding(db)).toEqual({ step: 'engine', finishedAt: null })
			expect(storedRow(db)?.updatedAt).toEqual(later)
		})
	})

	describe('advanceOnboarding', () => {
		beforeEach(() => {
			startOnboarding(db, started)
		})

		describe('on a step', () => {
			let transaction: ReturnType<typeof spyOn<TestDb, 'transaction'>>

			beforeEach(() => {
				transaction = spyOn(db, 'transaction')
			})

			afterEach(() => {
				transaction.mockRestore()
			})

			it('stores the next step and the answer in one transaction', () => {
				const next = advanceOnboarding(db, { step: 'home', choice: 'skip' }, later)

				expect(transaction).toHaveBeenCalledTimes(1)
				expect(next).toEqual({ step: 'notifications', home: 'skipped', finishedAt: null })
				expect(readOnboarding(db)).toEqual(next)
			})
		})

		it('does not move back when an earlier step is posted', () => {
			advanceOnboarding(db, { step: 'notifications', choice: 'done' }, later)
			advanceOnboarding(db, { step: 'engine', choice: 'skip' }, later)

			expect(readOnboarding(db)).toEqual({
				step: 'shortcut',
				notifications: 'done',
				finishedAt: null,
			})
		})

		it('closes the first run on done', () => {
			advanceOnboarding(db, { step: 'done', choice: 'done' }, later)

			expect(isOnboardingOpen(db)).toBe(false)
			expect(readOnboarding(db)).toEqual({ step: 'done', finishedAt: later.toISOString() })
		})

		it('leaves a finished run as it is', () => {
			advanceOnboarding(db, { step: 'done', choice: 'done' }, started)
			advanceOnboarding(db, { step: 'home', choice: 'skip' }, later)

			expect(readOnboarding(db)).toEqual({ step: 'done', finishedAt: started.toISOString() })
			expect(storedRow(db)?.updatedAt).toEqual(started)
		})
	})

	describe('next to the settings', () => {
		beforeEach(() => {
			startOnboarding(db, started)
		})

		it('is not read as a settings section', () => {
			expect(readSettings(db)).toEqual(defaultSettings())
		})

		it('is left as it is by a settings change', () => {
			updateSettings(db, { cardLanguage: 'de', digest: { time: '07:15' } })

			expect(readOnboarding(db)).toEqual({ step: 'engine', finishedAt: null })
			expect(storedRow(db)?.updatedAt).toEqual(started)
		})
	})
})
