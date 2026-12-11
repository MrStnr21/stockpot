// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { afterEach, beforeEach, describe, expect, it, jest, spyOn } from 'bun:test'
import { categoryRowFactory } from '#tests/factories/categories'
import { noteRowFactory } from '#tests/factories/notes'
import { advanceBy, advanceTo, jobRows } from '#tests/setup/jobs'
import { limitedUntil, startResearch, type ResearchHarness } from '#tests/setup/research'
import { eq } from 'drizzle-orm'

import { notes } from '#/server/db/schema/notes'
import { EngineError } from '#/server/engines/contract'
import { log } from '#/server/log'

import { readCardView } from './card-view'
import { researchNow } from './now'

const start = new Date('2026-11-20T10:00:00Z')

const reset = new Date('2026-11-20T11:00:00Z')

describe('research job draft redo', () => {
	let harness: ResearchHarness
	let warn: ReturnType<typeof spyOn<typeof log, 'warn'>>

	beforeEach(async () => {
		jest.useFakeTimers({ now: start })
		harness = await startResearch()
		warn = spyOn(log, 'warn').mockImplementation(() => {
			// Keep the expected warning out of the test log.
		})
	})

	afterEach(async () => {
		await harness.runner.stop()
		warn.mockRestore()
		jest.useRealTimers()
	})

	it('fails a redo on a rejected key and keeps the first-level draft', async () => {
		const { db, runner } = harness
		const category = await categoryRowFactory.transient({ db }).create({ format: 'brief' })
		const note = await noteRowFactory.transient({ db }).create({ categoryId: category.id })
		harness.gemini.failure = limitedUntil(reset)

		await harness.research([note.id])

		const draft = harness.cardsOf(note.id)

		expect(draft).toMatchObject([{ depth: 1, isDraft: true, engine: 'openai-compatible' }])
		harness.gemini.failure = new EngineError({ kind: 'auth' }, 'The primary key was rejected')
		harness.openAi.failure = new EngineError({ kind: 'auth' }, 'The backup key was rejected')

		await advanceTo(runner, reset.toISOString())

		const rows = jobRows(db)
		const view = readCardView(db, { get: () => null }, { noteId: note.id, now: reset })

		expect(rows).toMatchObject([
			{ status: 'done', attempts: 1 },
			{ status: 'failed', attempts: 1, lastError: 'The engine failed: auth' },
		])
		expect(harness.statusOf(note.id)).toBe('ready')
		expect(harness.cardsOf(note.id)).toEqual(draft)
		expect(view?.levels[0].failure).toMatchObject({ kind: 'auth' })
		expect(warn.mock.calls).toEqual([
			[
				'Job failed',
				{ kind: 'research', id: rows[1].id, attempt: 1, reason: 'The engine failed: auth' },
			],
		])
	})

	it.each(['fixed', 'still rejected'] as const)(
		'lets the owner request another rewrite with the key %s',
		async (key) => {
			const { db, job, runner } = harness
			const category = await categoryRowFactory.transient({ db }).create({ format: 'brief' })
			const note = await noteRowFactory.transient({ db }).create({ categoryId: category.id })
			harness.gemini.failure = limitedUntil(reset)
			await harness.research([note.id])

			const rejected = new EngineError({ kind: 'auth' }, 'The key was rejected')
			harness.gemini.failure = rejected
			harness.openAi.failure = rejected
			await advanceTo(runner, reset.toISOString())

			function level() {
				return readCardView(db, { get: () => null }, { noteId: note.id, now: new Date() })
					?.levels[0]
			}

			expect(level()).toMatchObject({ card: { isDraft: true }, failure: { kind: 'auth' } })
			db.update(notes).set({ status: 'archived' }).where(eq(notes.id, note.id)).run()
			harness.gemini.failure = key === 'fixed' ? null : rejected

			const requested = researchNow(
				{
					db,
					enqueue: (payload, priority) => {
						runner.enqueue(job, payload, { priority })
					},
				},
				[note.id],
			)

			expect(requested).toEqual([{ id: note.id, outcome: 'queued' }])
			expect(harness.statusOf(note.id)).toBe('ready')
			expect(level()?.failure).toBeNull()
			await advanceBy(runner, 0)

			if (key === 'fixed') {
				expect(jobRows(db).at(-1)).toMatchObject({ status: 'done', attempts: 1 })
				expect(level()).toMatchObject({ card: { isDraft: false, engine: 'gemini' }, failure: null })
			} else {
				expect(jobRows(db).at(-1)).toMatchObject({ status: 'failed', attempts: 1 })
				expect(level()).toMatchObject({ card: { isDraft: true }, failure: { kind: 'auth' } })
			}
		},
	)
})
