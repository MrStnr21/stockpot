// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

/*
 * The first run's state: one row in the `settings` table under `onboarding`. The settings reader
 * parses rows through an object schema that drops unknown keys, so it never sees this one.
 * No row means closed, so an instance whose owner predates the first run never sees it.
 */
import { eq, sql } from 'drizzle-orm'
import * as v from 'valibot'

import type { Db } from '#/server/db/client'
import { settings as settingsTable } from '#/server/db/schema/settings'
import { log } from '#/server/log'

import {
	advance,
	onboardingStateSchema,
	type OnboardingForm,
	type OnboardingState,
} from '../shared/onboarding'

const onboardingKey = 'onboarding'

/** The database or a transaction on it: both run the same synchronous queries. */
type Queries = Db | Parameters<Parameters<Db['transaction']>[0]>[0]

function writeState(db: Queries, state: OnboardingState, now: Date): void {
	db.insert(settingsTable)
		.values({ key: onboardingKey, value: state, updatedAt: now })
		.onConflictDoUpdate({
			target: settingsTable.key,
			set: { value: sql`excluded.value`, updatedAt: now },
		})
		.run()
}

/** The stored state, or `null` when there is none or it does not validate (logged, without the value). */
export function readOnboarding(db: Queries): OnboardingState | null {
	const row = db
		.select({ value: settingsTable.value })
		.from(settingsTable)
		.where(eq(settingsTable.key, onboardingKey))
		.get()

	if (row === undefined) {
		return null
	}

	const result = v.safeParse(onboardingStateSchema, row.value)

	if (!result.success) {
		log.warn('Onboarding state is invalid')

		return null
	}

	return result.output
}

/** Whether the first run still has steps to show: a valid row that has not finished. */
export function isOnboardingOpen(db: Queries): boolean {
	return readOnboarding(db)?.finishedAt === null
}

/** Opens the first run at the engine step, replacing any earlier row, so a new owner runs it again. */
export function startOnboarding(db: Queries, now: Date): OnboardingState {
	const state: OnboardingState = { step: 'engine', finishedAt: null }

	writeState(db, state, now)

	return state
}

/**
 * Applies a posted step in one transaction, so two tabs cannot drop each other's answers. A closed
 * first run stays closed: without a valid row nothing is written and the answer is `null`.
 */
export function advanceOnboarding(db: Db, form: OnboardingForm, now: Date): OnboardingState | null {
	return db.transaction((tx) => {
		const state = readOnboarding(tx)

		if (state === null) {
			return null
		}

		const next = advance(state, form, now)

		if (next !== state) {
			writeState(tx, next, now)
		}

		return next
	})
}
