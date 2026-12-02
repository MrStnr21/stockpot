// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { afterEach, describe, expect, it, setSystemTime } from 'bun:test'
import { noteRowFactory } from '#tests/factories/notes'
import { createTestDb } from '#tests/setup/db'
import { eq } from 'drizzle-orm'

import { notes } from '#/server/db/schema/notes'

import { archiveByTtl, deadlineOf } from './archive'

describe('deadlineOf', () => {
	it.each([
		{ firstShownAt: new Date('2026-11-20T23:30:00Z'), deadline: '2026-11-27T00:00:00Z' },
		{ firstShownAt: null, deadline: '2026-12-04T00:00:00Z' },
	])('returns the start of the local deadline day $deadline', ({ firstShownAt, deadline }) => {
		const lastActivityAt = new Date('2026-11-20T23:30:00Z')

		expect(deadlineOf({ firstShownAt, lastActivityAt }, 'UTC')).toEqual(new Date(deadline))
	})

	describe('on the archive run day', () => {
		afterEach(() => {
			setSystemTime()
		})

		it.each([
			{
				timeZone: 'UTC',
				day: '2026-11-27',
				shown: '2026-11-20T23:30:00Z',
				runAt: '2026-11-27T08:30:00Z',
				deadline: '2026-11-27T00:00:00Z',
				status: 'archived',
			},
			{
				timeZone: 'Asia/Tokyo',
				day: '2026-11-27',
				shown: '2026-11-20T23:30:00Z',
				runAt: '2026-11-28T00:30:00Z',
				deadline: '2026-11-27T15:00:00Z',
				status: 'ready',
			},
			{
				timeZone: 'Europe/Berlin',
				day: '2027-03-28',
				shown: '2027-03-22T07:30:00Z',
				runAt: '2027-03-28T06:30:00Z',
				deadline: '2027-03-28T22:00:00Z',
				status: 'ready',
			},
			{
				timeZone: 'Europe/Berlin',
				day: '2027-03-29',
				shown: '2027-03-22T07:30:00Z',
				runAt: '2027-03-29T06:30:00Z',
				deadline: '2027-03-28T22:00:00Z',
				status: 'archived',
			},
		])('leaves the note $status on $day in $timeZone', async (row) => {
			const { timeZone, day, shown, runAt, deadline, status } = row
			const { db, sqlite } = await createTestDb()
			const firstShownAt = new Date(shown)
			setSystemTime(new Date(runAt))

			try {
				const { id } = await noteRowFactory.transient({ db }).create({
					status: 'ready',
					firstShownAt,
					createdAt: firstShownAt,
					updatedAt: firstShownAt,
				})

				archiveByTtl(db, { day, timeZone, held: () => new Set() })

				expect(db.select().from(notes).where(eq(notes.id, id)).get()).toMatchObject({
					status,
					expiresAt: new Date(deadline),
				})
			} finally {
				sqlite.close()
			}
		})
	})
})
