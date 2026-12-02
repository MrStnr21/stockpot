// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { describe, expect, it } from 'bun:test'
import { digestRowFactory } from '#tests/factories/digests'
import { createTestDb } from '#tests/setup/db'

import { digests } from '#/server/db/schema/digests'

import { markOpened } from './opened'

describe('markOpened', () => {
	it('sets the first open time and keeps it on subsequent calls', async () => {
		const { db, sqlite } = await createTestDb()
		const { id } = await digestRowFactory.transient({ db }).create()
		const first = new Date('2026-11-19T08:30:00Z')

		expect(markOpened(db, id, first)).toBe(true)
		expect(markOpened(db, id, new Date('2026-11-19T10:30:00Z'))).toBe(true)
		expect(db.select({ openedAt: digests.openedAt }).from(digests).get()).toEqual({
			openedAt: first,
		})
		sqlite.close()
	})

	it('returns false for an unknown digest', async () => {
		const { db, sqlite } = await createTestDb()

		expect(markOpened(db, 1, new Date())).toBe(false)
		sqlite.close()
	})
})
