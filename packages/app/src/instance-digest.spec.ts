// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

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
} from 'bun:test'
import { storedBody } from '#tests/factories/card-bodies'
import { digestRowFactory } from '#tests/factories/digests'
import { explanationRowFactory } from '#tests/factories/explanations'
import { digestRouteFixture, todayAt, type DigestRouteFixture } from '#tests/setup/digest-routes'
import { jobRows } from '#tests/setup/jobs'
import { eq } from 'drizzle-orm'

import { instanceDeeperJob } from '#/instance'
import * as instance from '#/server/db/instance'
import { explanations } from '#/server/db/schema/explanations'
import { notes } from '#/server/db/schema/notes'
import { startRunner, stopRunner } from '#/server/jobs/runner'

import { instanceDigestAction, instanceDigestUndo, instanceToday } from './instance-digest'

describe('instance digest', () => {
	let fixture: DigestRouteFixture

	beforeEach(async () => {
		jest.useFakeTimers({ now: todayAt })
		fixture = await digestRouteFixture()
		spyOn(instance, 'instanceDb').mockResolvedValue(fixture.db)
	})

	afterEach(async () => {
		await stopRunner()
		mock.restore()
		jest.useRealTimers()
		fixture.sqlite.close()
	})

	function note() {
		const { db, noteId } = fixture

		return db.select().from(notes).where(eq(notes.id, noteId)).get()
	}

	it('marks a ready note read and restores it on Undo', async () => {
		const { digestId, noteId } = fixture
		const acted = await instanceDigestAction({ digestId, noteId, action: 'understood' })
		const read = note()?.status
		const undo = await instanceDigestUndo({ digestId, noteId, expected: 'understood' })

		expect(acted).toMatchObject({ kind: 'ok', item: { action: 'understood', actedBy: 'today' } })
		expect(read).toBe('read')
		expect(undo).toMatchObject({ kind: 'ok', item: { action: null, actedBy: null } })
		expect(note()?.status).toBe('ready')
	})

	it('keeps the first kept time across requests and clears it on Undo', async () => {
		const { digestId, noteId } = fixture
		await instanceDigestAction({ digestId, noteId, action: 'kept' })
		setSystemTime(new Date('2026-11-19T10:30:00Z'))
		await instanceDigestAction({ digestId, noteId, action: 'kept' })

		expect(note()?.keptAt).toEqual(todayAt)

		await instanceDigestUndo({ digestId, noteId, expected: 'kept' })

		expect(note()?.keptAt).toBeNull()
	})

	it('uses a stale tab’s digest id after the local date changes', async () => {
		const { db, digestId, noteId } = fixture

		setSystemTime(new Date('2026-11-20T08:30:00Z'))
		const newer = await digestRowFactory.transient({ db }).create({ day: '2026-11-20' })
		const fromOldTab = await instanceDigestAction({ digestId, noteId, action: 'kept' })
		const current = await instanceToday('en')

		expect(fromOldTab).toMatchObject({ kind: 'ok', item: { action: 'kept', actedBy: 'today' } })
		expect(current).toMatchObject({ digest: { id: newer.id }, items: [] })
	})

	it('queues level two once for the nightly batch and preserves the job on Undo', async () => {
		const { db, digestId, noteId } = fixture

		await startRunner({ db, jobs: [await instanceDeeperJob()] })

		const answers = await Promise.all([
			instanceDigestAction({ digestId, noteId, action: 'deeper' }),
			instanceDigestAction({ digestId, noteId, action: 'deeper' }),
		])

		const jobs = jobRows(db)

		expect(answers[0]).toMatchObject({ kind: 'ok', item: { deeperLevel: 2, action: 'deeper' } })
		expect(answers[1]).toEqual(answers[0])
		expect(jobs).toMatchObject([
			{
				kind: 'deeper',
				status: 'queued',
				priority: 0,
				payload: { noteId, depth: 2 },
				runAt: new Date('2026-11-20T06:30:00Z'),
			},
		])

		const undone = await instanceDigestUndo({ digestId, noteId, expected: 'deeper' })

		expect(undone).toMatchObject({ kind: 'ok', item: { action: null, actedBy: null } })
		expect(jobRows(db)).toEqual(jobs)
	})

	it('refuses Deeper on a card that has one level, and leaves it in the digest unread', async () => {
		const { db, digestId, noteId } = fixture

		await startRunner({ db, jobs: [await instanceDeeperJob()] })
		db.update(explanations)
			.set({ format: 'concept', body: storedBody('concept', 1) })
			.where(eq(explanations.noteId, noteId))
			.run()

		const refused = await instanceDigestAction({ digestId, noteId, action: 'deeper' })
		const { items } = await instanceToday('en')

		expect(refused).toEqual({ kind: 'conflict' })
		expect(jobRows(db)).toEqual([])
		expect(items).toMatchObject([{ action: null, card: { noteId, canGoDeeper: false } }])
	})

	it('keeps the action’s original level when a deeper card is saved later', async () => {
		const { db, digestId, noteId } = fixture

		await startRunner({ db, jobs: [await instanceDeeperJob()] })
		await instanceDigestAction({ digestId, noteId, action: 'deeper' })
		setSystemTime(new Date('2026-11-19T09:00:00Z'))
		db.insert(explanations)
			.values({
				...explanationRowFactory.build({ noteId, depth: 2, format: 'vocabulary' }),
				body: storedBody('vocabulary', 2),
				createdAt: new Date(),
			})
			.run()

		const view = await instanceToday('en')
		const duplicate = await instanceDigestAction({ digestId, noteId, action: 'deeper' })

		expect(view.items[0]).toMatchObject({ action: 'deeper', deeperLevel: 2 })
		expect(duplicate).toMatchObject({ kind: 'ok', item: { action: 'deeper', deeperLevel: 2 } })
	})
})
