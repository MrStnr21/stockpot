// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import type { Database } from 'bun:sqlite'
import {
	afterEach,
	beforeEach,
	describe,
	expect,
	it,
	jest,
	setSystemTime,
	spyOn,
	type Mock,
} from 'bun:test'
import { explanationRowFactory } from '#tests/factories/explanations'
import { noteRowFactory } from '#tests/factories/notes'
import { createTestDb, type TestDb } from '#tests/setup/db'
import { asc, eq } from 'drizzle-orm'

import { digestItems, digests } from '#/server/db/schema/digests'
import { notes } from '#/server/db/schema/notes'
import type { JobDefinition, ScheduledRun } from '#/server/jobs/types'
import { log, type Logger } from '#/server/log'

import { createMorningDigestJob } from './morning'

const day = '2026-11-21'

const caughtUpAt = new Date('2026-11-22T00:30:00Z')

describe('createMorningDigestJob', () => {
	let sqlite: Database
	let db: TestDb
	let researchedNow: Set<number>
	let morning: JobDefinition<ScheduledRun>
	let info: Mock<Logger['info']>

	async function noteWithCard(values: Partial<typeof notes.$inferInsert> = {}) {
		const note = await noteRowFactory.transient({ db }).create(values)
		await explanationRowFactory.transient({ db }).create({ noteId: note.id })

		return note
	}

	async function runMorning() {
		return morning.run({ day }, { id: 1, attempt: 1, signal: new AbortController().signal })
	}

	beforeEach(async () => {
		;({ sqlite, db } = await createTestDb())
		jest.useFakeTimers({ now: caughtUpAt })
		researchedNow = new Set()
		morning = createMorningDigestJob({
			db,
			limit: () => 2,
			timeZone: () => 'Asia/Tokyo',
			researchedNow: () => researchedNow,
		})
		info = spyOn(log, 'info').mockImplementation(() => {
			// Capture the log fields without writing to stdout.
		})
	})

	afterEach(() => {
		info.mockRestore()
		jest.useRealTimers()
		sqlite.close()
	})

	it('registers under the kind kept in scheduled rows', () => {
		expect(morning.kind).toBe('morning-digest')
	})

	it('uses the payload day, configured zone and limit, research-now ids, and run clock', async () => {
		const older = await noteWithCard()
		const privateNote = await noteWithCard({ isPrivate: true })
		// This falls on the fourth day in Tokyo and the third day in UTC.
		const later = await noteWithCard({ expiresAt: new Date('2026-11-23T17:00:00Z') })

		const alreadyOpened = await noteWithCard({
			isPrivate: true,
			firstShownAt: new Date(`${day}T06:00:00Z`),
		})

		researchedNow.add(alreadyOpened.id)

		await runMorning()

		const [digest] = db.select().from(digests).all()
		expect(digest.day).toBe(day)
		expect(db.select().from(digestItems).orderBy(asc(digestItems.position)).all()).toEqual([
			{ digestId: digest.id, noteId: privateNote.id, position: 0, action: null, actedAt: null },
			{ digestId: digest.id, noteId: older.id, position: 1, action: null, actedAt: null },
		])
		expect(
			db
				.select({ id: notes.id, firstShownAt: notes.firstShownAt })
				.from(notes)
				.orderBy(asc(notes.id))
				.all(),
		).toEqual([
			{ id: older.id, firstShownAt: caughtUpAt },
			{ id: privateNote.id, firstShownAt: caughtUpAt },
			{ id: later.id, firstShownAt: null },
			{ id: alreadyOpened.id, firstShownAt: alreadyOpened.firstShownAt },
		])
		expect(info.mock.calls).toEqual([
			['Selected the morning digest', { day, notes: 2, carriedOver: 1, created: true }],
		])
	})

	it('logs the stored result and writes nothing on a rerun for that day', async () => {
		const first = await noteWithCard()
		await runMorning()
		setSystemTime(new Date('2026-11-22T01:30:00Z'))
		db.update(digestItems)
			.set({ action: 'understood', actedAt: new Date() })
			.where(eq(digestItems.noteId, first.id))
			.run()
		await noteWithCard({ isPrivate: true })
		const writes = sqlite.query('SELECT total_changes() AS count')
		const before = writes.get()

		await runMorning()

		expect(writes.get()).toEqual(before)
		expect(info.mock.calls).toEqual([
			['Selected the morning digest', { day, notes: 1, carriedOver: 0, created: true }],
			['Selected the morning digest', { day, notes: 1, carriedOver: 1, created: false }],
		])
	})
})
