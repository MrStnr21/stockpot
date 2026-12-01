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
	mock,
	setSystemTime,
	spyOn,
	type Mock,
} from 'bun:test'
import { explanationRowFactory } from '#tests/factories/explanations'
import { noteRowFactory } from '#tests/factories/notes'
import { createTestDb, type TestDb } from '#tests/setup/db'
import { advanceBy } from '#tests/setup/jobs'
import { asc, eq } from 'drizzle-orm'

import { digestItems, digests } from '#/server/db/schema/digests'
import { notes } from '#/server/db/schema/notes'
import { createRunner } from '#/server/jobs/runner'
import type { JobDefinition, ScheduledRun } from '#/server/jobs/types'
import { log, type Logger } from '#/server/log'

import { createMorningDigestJob } from './morning'
import type { DigestNotice } from './push'

const day = '2026-11-21'

const caughtUpAt = new Date('2026-11-22T00:30:00Z')

describe('createMorningDigestJob', () => {
	let sqlite: Database
	let db: TestDb
	let researchedNow: Set<number>
	let morning: JobDefinition<ScheduledRun>
	let info: Mock<Logger['info']>
	let warn: Mock<Logger['warn']>
	let minutesOf: Mock<(id: number) => number | null>
	let notify: Mock<(notice: DigestNotice) => Promise<void>>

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
		minutesOf = mock(() => null)
		notify = mock(async () => {
			// Delivery is covered by the notifier spec.
		})
		morning = createMorningDigestJob({
			db,
			limit: () => 2,
			timeZone: () => 'Asia/Tokyo',
			researchedNow: () => researchedNow,
			minutesOf,
			notify,
		})
		info = spyOn(log, 'info').mockImplementation(() => {
			// Capture the log fields without writing to stdout.
		})
		warn = spyOn(log, 'warn').mockImplementation(() => {
			// Capture the log fields without writing to stderr.
		})
	})

	afterEach(() => {
		info.mockRestore()
		warn.mockRestore()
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
		expect(notify).toHaveBeenCalledTimes(1)
		expect(info.mock.calls).toEqual([
			['Selected the morning digest', { day, notes: 1, carriedOver: 0, created: true }],
			['Selected the morning digest', { day, notes: 1, carriedOver: 1, created: false }],
		])
	})

	it('notifies once when the daily schedule fires at 08:30 in Tokyo', async () => {
		const first = await noteWithCard()
		const privateNote = await noteWithCard({ isPrivate: true })
		minutesOf.mockImplementation((id) => (id === first.id ? 2 : 5))
		setSystemTime(new Date('2026-11-20T23:29:00Z'))

		const runner = createRunner({
			db,
			schedules: [{ job: morning, at: () => '08:30', priority: 'now' }],
			timeZone: () => 'Asia/Tokyo',
		})

		runner.start()

		try {
			await advanceBy(runner, 59_999)
			expect(notify).not.toHaveBeenCalled()

			await advanceBy(runner, 1)
			expect(notify.mock.calls).toEqual([
				[
					{
						notes: [
							{ term: privateNote.text, isPrivate: true },
							{ term: first.text, isPrivate: false },
						],
						minutes: 7,
					},
				],
			])
		} finally {
			await runner.stop()
		}
	})

	it('does not notify for an empty selection', async () => {
		await runMorning()

		expect(notify).not.toHaveBeenCalled()
	})

	it.each(['rejects', 'throws'])(
		'keeps the selection and warns when notify %s',
		async (failure) => {
			const note = await noteWithCard()
			const error = new Error(note.text)

			if (failure === 'rejects') {
				notify.mockRejectedValue(error)
			} else {
				notify.mockImplementation(() => {
					throw error
				})
			}

			await runMorning()

			const [digest] = db.select().from(digests).all()
			expect(digest.day).toBe(day)
			expect(db.select().from(digestItems).all()).toMatchObject([
				{ digestId: digest.id, noteId: note.id },
			])
			expect(warn.mock.calls).toEqual([['Could not send the morning digest push', { day }]])
		},
	)
})
