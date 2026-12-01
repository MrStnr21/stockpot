// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import type { Database } from 'bun:sqlite'
import { afterEach, beforeEach, describe, expect, it, jest } from 'bun:test'
import { jobRowFactory } from '#tests/factories/jobs'
import { noteRowFactory } from '#tests/factories/notes'
import { createTestDb, type TestDb } from '#tests/setup/db'

import { pendingResearchNoteIds, researchedNowNoteIds } from './pending'

describe('research job payloads', () => {
	let sqlite: Database
	let db: TestDb

	beforeEach(async () => {
		jest.useFakeTimers({ now: new Date('2026-11-18T06:30:00Z') })
		;({ sqlite, db } = await createTestDb())
	})

	afterEach(() => {
		sqlite.close()
		jest.useRealTimers()
	})

	it('collects each note id once across queued and running research jobs', async () => {
		const [queued, running] = await noteRowFactory.transient({ db }).createList(2)
		const job = jobRowFactory.transient({ db }).params({ kind: 'research' })
		await job.create({ payload: { noteId: queued.id }, status: 'queued' })
		await job.create({ payload: { noteId: running.id }, status: 'running' })
		await job.create({ payload: { noteId: running.id }, status: 'queued' })

		expect(pendingResearchNoteIds(db)).toEqual(new Set([queued.id, running.id]))
	})

	it('ignores malformed payloads and keeps valid note ids', async () => {
		const { id } = await noteRowFactory.transient({ db }).create()
		const job = jobRowFactory.transient({ db }).params({ kind: 'research' })
		await job.create({ payload: [id] })
		await job.create({ payload: {} })
		await job.create({ payload: { noteId: String(id) } })
		await job.create({ payload: { noteId: id + 0.5 } })
		await job.create({ payload: { noteId: id } })

		expect(pendingResearchNoteIds(db)).toEqual(new Set([id]))
	})

	it.each(['queued', 'running', 'done', 'failed'] as const)(
		'counts a %s research-now job',
		async (status) => {
			const { id } = await noteRowFactory.transient({ db }).create()
			await jobRowFactory.transient({ db }).create({
				kind: 'research',
				payload: { noteId: id, now: true },
				status,
			})

			expect(researchedNowNoteIds(db)).toEqual(new Set([id]))
		},
	)

	it.each([
		['research', { noteId: 1 }],
		['deeper', { noteId: 1, depth: 2, now: true }],
		['research', { noteId: 1.5, now: true }],
		['research', { noteId: 1, now: 'true' }],
	] as const)(
		'ignores a %s job with payload %j in the research-now lookup',
		async (kind, payload) => {
			await jobRowFactory.transient({ db }).create({ kind, payload })

			expect(researchedNowNoteIds(db)).toEqual(new Set())
		},
	)
})
