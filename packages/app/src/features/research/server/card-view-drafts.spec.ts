// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import type { Database } from 'bun:sqlite'
import { afterEach, beforeEach, describe, expect, it } from 'bun:test'
import { engineRunRowFactory, jobRowFactory } from '#tests/factories/jobs'
import { noteRowFactory } from '#tests/factories/notes'
import { createTestDb, type TestDb } from '#tests/setup/db'
import { storeCard } from '#tests/setup/deeper'
import * as v from 'valibot'

import { cardViewSchema } from '#/features/research/shared/card-view'
import { priorities } from '#/server/jobs/queue'

import { readCardView } from './card-view'

const now = new Date('2026-11-19T09:00:00Z')

const runAt = new Date('2026-11-20T06:30:00Z')

const auth = { kind: 'auth', cause: null, attempts: 1, engine: null }

describe('readCardView for a draft redo', () => {
	let sqlite: Database
	let db: TestDb

	beforeEach(async () => {
		;({ sqlite, db } = await createTestDb())
	})

	afterEach(() => {
		sqlite.close()
	})

	function read(noteId: number) {
		const view = readCardView(db, { get: () => null }, { noteId, now })

		return v.parse(cardViewSchema, view)
	}

	async function failedJob(noteId: number, depth: 1 | 2) {
		return jobRowFactory.transient({ db }).create({
			kind: depth === 1 ? 'research' : 'deeper',
			payload: depth === 1 ? { noteId } : { noteId, depth },
			status: 'failed',
			attempts: 1,
			lastError: 'The engine failed: auth',
			finishedAt: now,
		})
	}

	it.each([false, true])(
		'reports a failed level-2 redo when the card has isDraft=%p',
		async (isDraft) => {
			const { id: noteId } = await noteRowFactory.transient({ db }).create({ status: 'read' })

			await storeCard(db, { noteId, depth: 1 })
			await storeCard(db, { noteId, depth: 2, isDraft })
			await failedJob(noteId, 2)

			expect(read(noteId).levels[1]).toMatchObject({
				card: { isDraft },
				failure: isDraft ? auth : null,
			})
		},
	)

	it.each([false, true])(
		'reports the rejecting engine on level 1 when the card has isDraft=%p',
		async (isDraft) => {
			const { id: noteId } = await noteRowFactory.transient({ db }).create({ status: 'ready' })

			await storeCard(db, { noteId, depth: 1, isDraft })
			const { id: jobId } = await failedJob(noteId, 1)

			await engineRunRowFactory.transient({ db }).create({
				jobId,
				engine: 'gemini',
				task: 'explain',
				outcome: 'auth',
			})

			expect(read(noteId).levels[0]).toMatchObject({
				card: { isDraft },
				failure: isDraft ? { ...auth, engine: 'gemini' } : null,
			})
		},
	)

	it('leaves the failure of a first unwritten card on research', async () => {
		const { id: noteId } = await noteRowFactory.transient({ db }).create({ status: 'failed' })
		await failedJob(noteId, 1)

		expect(read(noteId)).toMatchObject({
			levels: [{ card: null, failure: null }, {}, {}],
			research: { failure: auth },
		})
	})

	it.each([
		{ status: 'queued', priority: 'batch', redoAt: runAt.toISOString() },
		{ status: 'queued', priority: 'now', redoAt: runAt.toISOString() },
		{ status: 'running', priority: 'batch', redoAt: runAt.toISOString() },
		{ status: 'done', priority: 'batch', redoAt: null },
	] as const)(
		'hides the failed first-level redo when a newer $priority job is $status',
		async ({ status, priority, redoAt }) => {
			const { id: noteId } = await noteRowFactory.transient({ db }).create({ status: 'ready' })

			await storeCard(db, { noteId, depth: 1, isDraft: true })
			await failedJob(noteId, 1)
			await jobRowFactory.transient({ db }).create({
				kind: 'research',
				payload: { noteId },
				status,
				priority: priorities[priority],
				runAt,
			})

			expect(read(noteId).levels[0]).toMatchObject({
				card: { isDraft: true, redoAt },
				failure: null,
			})
		},
	)
})
