// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import type { Database } from 'bun:sqlite'
import { afterEach, beforeEach, describe, expect, it } from 'bun:test'
import { engineRunRowFactory, jobRowFactory } from '#tests/factories/jobs'
import { createTestDb, type TestDb } from '#tests/setup/db'
import { drizzle } from 'drizzle-orm/bun-sqlite'

import { insertJob } from '#/server/jobs/queue'

import { noteJobs } from './card-jobs'

const now = new Date('2026-11-19T09:00:00Z')

const finishedAt = new Date('2026-11-19T06:41:00Z')

const timeout = {
	kind: 'timeout',
	cause: null,
	attempts: 3,
	at: finishedAt.toISOString(),
	engine: null,
} as const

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

		expect(noteJobs(db, { id: 1, failed: true, hasFirstDraft: true }, now)).toMatchObject({
			levelFailures: [timeout, timeout, { ...timeout, kind: 'invalid' }],
			failure: timeout,
		})
	})

	it.each([
		{ failed: false, hasFirstDraft: false, lookups: 0 },
		{ failed: false, hasFirstDraft: true, lookups: 1 },
		{ failed: true, hasFirstDraft: true, lookups: 1 },
	])(
		'limits research reads for failed=$failed and hasFirstDraft=$hasFirstDraft',
		async (options) => {
			await job.create({ kind: 'research', payload: { noteId: 1 } })

			const researchQueries: { query: string; params: unknown[] }[] = []

			const tracedDb = drizzle({
				client: sqlite,
				logger: {
					logQuery(query, params) {
						if (params.includes('research')) {
							researchQueries.push({ query, params })
						}
					},
				},
			})

			noteJobs(
				tracedDb,
				{ id: 1, failed: options.failed, hasFirstDraft: options.hasFirstDraft },
				now,
			)

			expect(researchQueries.filter(({ params }) => params.includes('failed'))).toHaveLength(0)
			expect(researchQueries.filter(({ query }) => query.includes('json_extract'))).toHaveLength(
				options.lookups,
			)
		},
	)

	it('uses a batch failure that finished after a newer now job failed', async () => {
		await job.create({
			payload: { noteId: 1, depth: 2 },
			lastError: 'The engine failed: invalid',
			finishedAt: now,
		})
		await job.create({ payload: { noteId: 1, depth: 2, now: true }, priority: 10, attempts: 1 })

		expect(noteJobs(db, { id: 1, failed: false }, now).levelFailures[1]).toMatchObject({
			kind: 'invalid',
			attempts: 3,
			at: now.toISOString(),
		})
	})

	it('reports the rejecting engine from the attempt that failed the job', async () => {
		const { id: jobId } = await job.create({
			payload: { noteId: 1, depth: 2 },
			lastError: 'The engine failed: auth',
			startedAt: finishedAt,
			attempts: 2,
		})

		const run = engineRunRowFactory.transient({ db }).params({
			jobId,
			task: 'explain',
			outcome: 'auth',
		})

		await run.create({ engine: 'agent-command', startedAt: new Date('2026-11-19T06:40:00Z') })
		await run.create({ engine: 'gemini', startedAt: finishedAt })

		expect(noteJobs(db, { id: 1, failed: false }, now).levelFailures[1]).toMatchObject({
			kind: 'auth',
			engine: 'gemini',
		})
	})

	it.each([
		{ kind: 'auth', first: 'agent-command', second: null, engine: 'agent-command' },
		{ kind: 'auth', first: 'gemini', second: 'agent-command', engine: 'gemini' },
		{ kind: 'auth', first: null, second: null, engine: null },
		{ kind: 'timeout', first: 'agent-command', second: null, engine: null },
	])(
		'identifies the engine for $kind after a rejection from $first',
		async ({ kind, first, second, engine }) => {
			const { id: jobId } = await job.create({
				payload: { noteId: 1, depth: 2 },
				lastError: `The engine failed: ${kind}`,
			})

			const run = engineRunRowFactory.transient({ db }).params({ jobId, task: 'explain' })

			if (first !== null) {
				await run.create({ engine: first, outcome: 'auth' })
			}

			if (second !== null) {
				await run.create({ engine: second, outcome: 'auth' })
			}

			expect(noteJobs(db, { id: 1, failed: false }, now).levelFailures[1]).toMatchObject({
				kind,
				engine,
			})
		},
	)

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
})
