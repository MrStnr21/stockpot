// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { describe, expect, it } from 'bun:test'
import { jobRowFactory } from '#tests/factories/jobs'
import { createTestDb } from '#tests/setup/db'

import { heldNoteIds } from './instance-morning'

describe('heldNoteIds', () => {
	it('holds notes for queued and running research and deeper jobs', async () => {
		const { db, sqlite } = await createTestDb()
		const at = new Date('2026-11-28T08:30:00Z')
		const jobs = jobRowFactory.transient({ db }).params({ runAt: at, createdAt: at, updatedAt: at })

		try {
			await jobs.create({ kind: 'research', status: 'queued', payload: { noteId: 1 } })
			await jobs.create({
				kind: 'deeper',
				status: 'running',
				payload: { noteId: 2, depth: 2 },
				startedAt: at,
			})
			await jobs.create({
				kind: 'research',
				status: 'done',
				payload: { noteId: 3 },
				finishedAt: at,
			})
			await jobs.create({
				kind: 'deeper',
				status: 'done',
				payload: { noteId: 4, depth: 2 },
				finishedAt: at,
			})

			expect(heldNoteIds(db)).toEqual(new Set([1, 2]))
		} finally {
			sqlite.close()
		}
	})
})
