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
import { termRowFactory } from '#tests/factories/terms'
import { createTestDb, type TestDb } from '#tests/setup/db'
import { jobRows } from '#tests/setup/jobs'
import { eq } from 'drizzle-orm'

import { updateSettings } from '#/features/settings/server'
import { instanceDeeperJob } from '#/instance'
import * as instance from '#/server/db/instance'
import { notes } from '#/server/db/schema/notes'
import { startRunner, stopRunner } from '#/server/jobs/runner'
import { log, type Logger } from '#/server/log'

import { instanceRepeatSignal } from './instance-repeats'

const start = new Date('2026-11-21T06:00:00Z')

const shownAt = new Date('2026-11-20T07:30:00Z')

describe('instanceRepeatSignal', () => {
	let sqlite: Database
	let db: TestDb
	let termId: number
	let warn: Mock<Logger['warn']>

	beforeEach(async () => {
		;({ sqlite, db } = await createTestDb())
		jest.useFakeTimers({ now: start })
		updateSettings(db, { digest: { timeZone: 'UTC', batchTime: '06:30' } })
		;({ id: termId } = await termRowFactory.transient({ db }).create())
		spyOn(instance, 'instanceDb').mockResolvedValue(db)
		spyOn(log, 'info').mockImplementation(() => {
			// Keep expected signals out of the test log.
		})
		warn = spyOn(log, 'warn').mockImplementation(() => {
			// Keep the expected warning out of the test log.
		})
	})

	afterEach(async () => {
		await stopRunner()
		mock.restore()
		jest.useRealTimers()
		sqlite.close()
	})

	async function capture() {
		return noteRowFactory.transient({ db }).create({ termId })
	}

	async function earlierNote(status: 'ready' | 'archived' = 'ready') {
		return noteRowFactory.transient({ db }).create({ termId, firstShownAt: shownAt, status })
	}

	async function runJobs() {
		await startRunner({ db, jobs: [await instanceDeeperJob()] })
	}

	it('restores the earlier card and queues just one batch job for simultaneous repeats', async () => {
		await runJobs()
		const earlier = await earlierNote('archived')
		await explanationRowFactory
			.transient({ db })
			.create({ noteId: earlier.id, format: 'vocabulary' })
		const first = await capture()
		const second = await capture()

		expect(
			await Promise.all([instanceRepeatSignal(first.id), instanceRepeatSignal(second.id)]),
		).toEqual([
			{ noteId: first.id, earlierId: earlier.id, outcome: 'queued' },
			{ noteId: second.id, earlierId: earlier.id, outcome: 'pending' },
		])
		expect(jobRows(db)).toMatchObject([
			{
				kind: 'deeper',
				status: 'queued',
				priority: 0,
				runAt: new Date('2026-11-21T06:30:00Z'),
			},
		])
		expect(jobRows(db).map(({ payload }) => payload)).toEqual([{ noteId: earlier.id, depth: 2 }])
		expect(db.select().from(notes).where(eq(notes.id, earlier.id)).get()).toMatchObject({
			status: 'ready',
			firstShownAt: shownAt,
		})
	})

	it('queues level three for the next night after the batch time', async () => {
		setSystemTime(new Date('2026-11-21T06:31:00Z'))
		await runJobs()
		const earlier = await earlierNote()
		const cards = explanationRowFactory.transient({ db })
		await cards.create({ noteId: earlier.id, format: 'vocabulary' })
		await cards.create({ noteId: earlier.id, format: 'vocabulary', depth: 2 })
		const repeat = await capture()

		expect(await instanceRepeatSignal(repeat.id)).toEqual({
			noteId: repeat.id,
			earlierId: earlier.id,
			outcome: 'queued',
		})
		expect(jobRows(db)).toMatchObject([
			{ payload: { noteId: earlier.id, depth: 3 }, runAt: new Date('2026-11-22T06:30:00Z') },
		])
	})

	it.each([
		['no_card', []],
		['deepest', [1, 2, 3]],
	] as const)('returns %s without enqueueing', async (outcome, depths) => {
		await runJobs()
		const earlier = await earlierNote()
		const cards = explanationRowFactory.transient({ db })

		await Promise.all(
			depths.map(async (depth) =>
				cards.create({ noteId: earlier.id, format: 'vocabulary', depth }),
			),
		)

		const repeat = await capture()

		expect(await instanceRepeatSignal(repeat.id)).toEqual({
			noteId: repeat.id,
			earlierId: earlier.id,
			outcome,
		})
		expect(jobRows(db)).toEqual([])
	})

	it('leaves an earlier card that has one level in the archive, and queues nothing', async () => {
		await runJobs()
		const earlier = await earlierNote('archived')
		await explanationRowFactory.transient({ db }).create({ noteId: earlier.id, format: 'concept' })
		const repeat = await capture()

		expect(await instanceRepeatSignal(repeat.id)).toMatchObject({ outcome: 'deepest' })
		expect(jobRows(db)).toEqual([])
		expect(db.select().from(notes).where(eq(notes.id, earlier.id)).get()?.status).toBe('archived')
	})

	it('warns and returns a failure when the runner is unavailable', async () => {
		const earlier = await earlierNote()
		await explanationRowFactory
			.transient({ db })
			.create({ noteId: earlier.id, format: 'vocabulary' })
		const repeat = await capture()
		const ids = { noteId: repeat.id, earlierId: earlier.id }

		expect(await instanceRepeatSignal(repeat.id)).toEqual({ ...ids, outcome: 'failed' })
		expect(warn.mock.calls).toEqual([['Could not queue the next level for a repeat', ids]])
		expect(jobRows(db)).toEqual([])
	})
})
