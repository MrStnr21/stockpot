// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import type { Database } from 'bun:sqlite'
import { afterEach, beforeEach, describe, expect, it, mock, type Mock } from 'bun:test'
import { jobRowFactory } from '#tests/factories/jobs'
import { noteRowFactory } from '#tests/factories/notes'
import { createTestDb, type TestDb } from '#tests/setup/db'
import { storeCard } from '#tests/setup/deeper'
import { eq } from 'drizzle-orm'

import { notes } from '#/server/db/schema/notes'
import type { Priority } from '#/server/jobs/queue'

import * as deeper from './deeper'
import type { DeeperPayload } from './depth'

describe('requestRedo', () => {
	let sqlite: Database
	let db: TestDb
	let enqueue: Mock<(payload: DeeperPayload, priority: Priority) => void>

	beforeEach(async () => {
		;({ sqlite, db } = await createTestDb())
		enqueue = mock(() => {
			// A spec reads the calls.
		})
	})

	afterEach(() => {
		sqlite.close()
	})

	async function archivedNote() {
		const note = await noteRowFactory.transient({ db }).create({ status: 'archived' })

		await storeCard(db, { noteId: note.id, depth: 1 })

		return note.id
	}

	function statusOf(id: number) {
		return db.select({ status: notes.status }).from(notes).where(eq(notes.id, id)).get()?.status
	}

	function request(id: number, depth: 2 | 3) {
		return deeper.requestRedo({ db, enqueue }, id, depth)
	}

	it('returns a queued result synchronously and reopens the archived draft as ready', async () => {
		const id = await archivedNote()
		await storeCard(db, { noteId: id, depth: 2, isDraft: true })

		expect(request(id, 2)).toEqual({ id, outcome: 'queued', depth: 2 })
		expect(enqueue.mock.calls).toEqual([[{ noteId: id, depth: 2, now: true }, 'now']])
		expect(statusOf(id)).toBe('ready')
	})

	it('returns done for a finished level and reopens the note without queueing', async () => {
		const id = await archivedNote()
		await storeCard(db, { noteId: id, depth: 2 })

		expect(request(id, 2)).toEqual({ id, outcome: 'done', depth: 2 })
		expect(enqueue).not.toHaveBeenCalled()
		expect(statusOf(id)).toBe('ready')
	})

	it('returns no_draft for an unwritten level and leaves the note archived', async () => {
		const id = await archivedNote()
		await storeCard(db, { noteId: id, depth: 2, isDraft: true })

		expect(request(id, 3)).toEqual({ id, outcome: 'no_draft', depth: 3 })
		expect(enqueue).not.toHaveBeenCalled()
		expect(statusOf(id)).toBe('archived')
	})

	it('returns not_found for a deleted or missing note without queueing or reopening', async () => {
		const id = await archivedNote()
		await storeCard(db, { noteId: id, depth: 2, isDraft: true })
		db.update(notes).set({ deletedAt: new Date() }).where(eq(notes.id, id)).run()

		expect(request(id, 2)).toEqual({ id, outcome: 'not_found', depth: 2 })
		expect(request(id + 1, 2)).toEqual({ id: id + 1, outcome: 'not_found', depth: 2 })
		expect(enqueue).not.toHaveBeenCalled()
		expect(statusOf(id)).toBe('archived')
	})

	it.each([
		['batch', 0, 'queued'],
		['now', 10, 'running'],
	] as const)(
		'returns pending for an active %s job and reopens the note',
		async (priority, rank, status) => {
			const id = await archivedNote()
			await storeCard(db, { noteId: id, depth: 3, isDraft: true })
			await jobRowFactory.transient({ db }).create({
				kind: 'deeper',
				payload:
					priority === 'batch' ? { noteId: id, depth: 3 } : { noteId: id, depth: 3, now: true },
				priority: rank,
				status,
			})

			expect(request(id, 3)).toEqual({ id, outcome: 'pending', depth: 3 })
			expect(enqueue).not.toHaveBeenCalled()
			expect(statusOf(id)).toBe('ready')
		},
	)

	it('ignores jobs for another note or level, and jobs that are done or failed', async () => {
		const id = await archivedNote()
		const other = await archivedNote()
		await storeCard(db, { noteId: id, depth: 2, isDraft: true })
		const jobs = jobRowFactory.transient({ db }).params({ kind: 'deeper' })
		await jobs.create({ payload: { noteId: other, depth: 2 }, status: 'queued' })
		await jobs.create({ payload: { noteId: id, depth: 3 }, status: 'running' })
		await jobs.create({ payload: { noteId: id, depth: 2 }, status: 'done' })
		await jobs.create({ payload: { noteId: id, depth: 2, now: true }, status: 'failed' })

		expect(request(id, 2)).toEqual({ id, outcome: 'queued', depth: 2 })
		expect(enqueue).toHaveBeenCalledTimes(1)
	})
})
