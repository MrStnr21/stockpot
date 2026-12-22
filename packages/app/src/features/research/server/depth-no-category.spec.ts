// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { afterEach, beforeEach, describe, expect, it, jest, spyOn } from 'bun:test'
import { categoryRowFactory } from '#tests/factories/categories'
import { noteRowFactory } from '#tests/factories/notes'
import { storeCard } from '#tests/setup/deeper'
import { advanceBy, jobRows } from '#tests/setup/jobs'
import { startResearch, type ResearchHarness } from '#tests/setup/research'

import { categories } from '#/server/db/schema/notes'
import { log } from '#/server/log'

import { readCardView } from './card-view'

const lastError = 'No category is left to write the card in. Add one under Categories in Settings.'

describe('deeper job without a category', () => {
	let harness: ResearchHarness
	let warn: ReturnType<typeof spyOn<typeof log, 'warn'>>
	let noteId: number

	beforeEach(async () => {
		jest.useFakeTimers({ now: new Date('2026-11-20T10:00:00Z') })
		harness = await startResearch()
		warn = spyOn(log, 'warn').mockImplementation(() => {
			// Keep the expected warnings out of the test log.
		})

		const note = await noteRowFactory.transient({ db: harness.db }).create({ status: 'read' })

		noteId = note.id
		await storeCard(harness.db, { noteId, depth: 1 })
	})

	afterEach(async () => {
		await harness.runner.stop()
		warn.mockRestore()
		jest.useRealTimers()
	})

	function deleteCategories() {
		harness.db.delete(categories).run()
	}

	function secondLevel() {
		return readCardView(harness.db, { get: () => null }, { noteId, now: new Date() })?.levels[1]
	}

	it.each(['now', 'batch'] as const)(
		'fails a %s job once without calling an engine, and the level says why',
		async (priority) => {
			deleteCategories()

			await harness.deepen(noteId, 2, priority)
			await advanceBy(harness.runner, 3_600_000)

			expect(jobRows(harness.db)).toMatchObject([{ status: 'failed', attempts: 1, lastError }])
			expect(secondLevel()).toMatchObject({ card: null, failure: { cause: 'no_category' } })
			expect(harness.statusOf(noteId)).toBe('read')
			expect(harness.gemini.calls).toEqual([])
			expect(harness.notify).not.toHaveBeenCalled()
		},
	)

	it('fails a job queued before the last category was deleted', async () => {
		const { db, deeperJob, runner } = harness

		runner.enqueue(deeperJob, { noteId, depth: 2 }, { runAt: new Date(Date.now() + 60_000) })
		deleteCategories()
		await advanceBy(runner, 60_000)

		expect(jobRows(db)).toMatchObject([{ status: 'failed', attempts: 1, lastError }])
		expect(secondLevel()?.failure).toMatchObject({ cause: 'no_category' })
	})

	it('keeps a draft with the reason and rewrites it once there is a category', async () => {
		await storeCard(harness.db, { noteId, depth: 2, isDraft: true })
		deleteCategories()

		await harness.deepen(noteId, 2)

		expect(secondLevel()).toMatchObject({
			card: { isDraft: true, redoAt: null },
			failure: { cause: 'no_category' },
		})

		await categoryRowFactory.transient({ db: harness.db }).create({ format: 'brief' })
		await harness.deepen(noteId, 2)

		expect(secondLevel()).toMatchObject({ card: { isDraft: false }, failure: null })
	})

	it('still skips a level that is already written', async () => {
		await storeCard(harness.db, { noteId, depth: 2 })
		deleteCategories()

		await harness.deepen(noteId, 2)

		expect(jobRows(harness.db)).toMatchObject([{ status: 'done', attempts: 1 }])
	})
})
