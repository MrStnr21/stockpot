// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import type { Database } from 'bun:sqlite'
import { afterEach, beforeEach, describe, expect, it } from 'bun:test'
import { storedBody } from '#tests/factories/card-bodies'
import { explanationRowFactory } from '#tests/factories/explanations'
import { jobRowFactory } from '#tests/factories/jobs'
import { noteRowFactory } from '#tests/factories/notes'
import { createTestDb, type TestDb } from '#tests/setup/db'

import { explanations } from '#/server/db/schema/explanations'
import { insertJob } from '#/server/jobs/queue'

import { noteJobs } from './card-jobs'
import { readCardView } from './card-view'

const now = new Date('2026-11-19T09:00:00Z')

const finishedAt = new Date('2026-11-19T06:41:00Z')

const timeout = { kind: 'timeout', cause: null, attempts: 3, at: finishedAt.toISOString() } as const

describe('noteJobs', () => {
	let sqlite: Database
	let db: TestDb
	let job: ReturnType<typeof jobRowFactory.transient>

	beforeEach(async () => {
		;({ sqlite, db } = await createTestDb())
		job = jobRowFactory.transient({ db }).params({
			kind: 'deeper',
			status: 'failed',
			lastError: 'The engine failed: timeout',
			attempts: 3,
			finishedAt,
		})
	})

	afterEach(() => {
		sqlite.close()
	})

	it('gives each level its latest failure, scoped by note and depth', async () => {
		await job.create({ payload: { noteId: 1, depth: 2 }, lastError: 'The engine failed: invalid' })
		await job.create({ payload: { noteId: 1, depth: 2 } })
		await job.create({ payload: { noteId: 1, depth: 3 }, lastError: 'The engine failed: invalid' })
		await job.create({ payload: { noteId: 2, depth: 2 }, lastError: 'The engine failed: auth' })
		await job.create({ kind: 'research', payload: { noteId: 1 } })

		expect(noteJobs(db, { id: 1, failed: true }, now)).toMatchObject({
			levelFailures: [null, timeout, { ...timeout, kind: 'invalid' }],
			failure: timeout,
		})
	})

	it.each([
		'No engine is configured for explain. Set one up on the Engines page in Settings.',
		'No engine is configured for explain',
	])('reads the cause from %s', async (lastError) => {
		await job.create({ payload: { noteId: 1, depth: 2 }, lastError, attempts: 1 })

		expect(noteJobs(db, { id: 1, failed: false }, now).levelFailures).toEqual([
			null,
			{ ...timeout, kind: 'error', cause: 'no_engine', attempts: 1 },
			null,
		])
	})

	it.each(['queued', 'running', 'done'] as const)(
		'hides a failure when a newer job is %s',
		async (status) => {
			await job.create({ payload: { noteId: 1, depth: 2 } })
			await job.create({ payload: { noteId: 1, depth: 2, now: true }, status, lastError: null })

			expect(noteJobs(db, { id: 1, failed: false }, now).levelFailures).toEqual([null, null, null])
		},
	)

	it.each([
		{ priority: 'batch', failure: timeout },
		{ priority: 'now', failure: null },
	] as const)(
		'reads a newer failure with a job queued for $priority',
		async ({ priority, failure }) => {
			const payload = { noteId: 1, depth: 2 }

			insertJob(db, { kind: 'deeper', payload, priority, runAt: now })
			await job.create({ payload })

			expect(noteJobs(db, { id: 1, failed: false }, now)).toMatchObject({
				levels: [null, expect.objectContaining({ state: 'queued', priority }), null],
				levelFailures: [null, failure, null],
			})
		},
	)

	it('hides a failure when the same level is later queued for the night', async () => {
		const payload = { noteId: 1, depth: 2 }

		await job.create({ payload })
		insertJob(db, { kind: 'deeper', payload, priority: 'batch', runAt: now })

		expect(noteJobs(db, { id: 1, failed: false }, now).levelFailures).toEqual([null, null, null])
	})

	it('keeps a level 2 failure when level 3 is later queued for the night', async () => {
		await job.create({ payload: { noteId: 1, depth: 2 } })
		insertJob(db, {
			kind: 'deeper',
			payload: { noteId: 1, depth: 3 },
			priority: 'batch',
			runAt: now,
		})

		expect(noteJobs(db, { id: 1, failed: false }, now).levelFailures).toEqual([null, timeout, null])
	})

	it.each([false, true])('hides the failure behind a card with isDraft=%p', async (isDraft) => {
		const note = await noteRowFactory.transient({ db }).create({ status: 'read' })

		const rows = ([1, 2] as const).map((depth) => {
			const row = explanationRowFactory.build({
				noteId: note.id,
				depth,
				format: 'technology',
				isDraft: depth === 2 && isDraft,
			})

			row.body = storedBody('technology', depth)

			return row
		})

		db.insert(explanations).values(rows).run()
		await job.create({ payload: { noteId: note.id, depth: 2 } })

		const view = readCardView(db, { get: () => null }, { noteId: note.id, now })

		expect(view?.levels[1]).toMatchObject({ card: { isDraft }, failure: null })
	})
})
