// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { afterEach, beforeEach, describe, expect, it, jest, spyOn } from 'bun:test'
import { noteRowFactory } from '#tests/factories/notes'
import { storeCard } from '#tests/setup/deeper'
import { advanceBy, advanceTo, jobRows } from '#tests/setup/jobs'
import { limitedUntil, startResearch, type ResearchHarness } from '#tests/setup/research'

import { EngineError } from '#/server/engines/contract'
import { log } from '#/server/log'

import { readCardView } from './card-view'
import * as deeper from './deeper'

const start = new Date('2026-11-20T10:00:00Z')

const reset = new Date('2026-11-20T11:00:00Z')

describe('deeper job draft redo', () => {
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

	it('clears the level 2 draft and its failure after a requested rewrite succeeds', async () => {
		const { db, deeperJob, runner } = harness
		const note = await noteRowFactory.transient({ db }).create({ status: 'ready' })
		await storeCard(db, { noteId: note.id, depth: 1 })
		harness.gemini.failure = limitedUntil(reset)

		await harness.deepen(note.id, 2)

		const rejected = new EngineError({ kind: 'auth' }, 'The key was rejected')
		harness.gemini.failure = rejected
		harness.openAi.failure = rejected
		await advanceTo(runner, reset.toISOString())

		function level() {
			return readCardView(db, { get: () => null }, { noteId: note.id, now: new Date() })?.levels[1]
		}

		expect(level()).toMatchObject({ card: { isDraft: true }, failure: { kind: 'auth' } })
		harness.gemini.failure = null

		const requested = deeper.requestRedo(
			{
				db,
				enqueue: (payload, priority) => {
					runner.enqueue(deeperJob, payload, { priority, runAt: new Date() })
				},
			},
			note.id,
			2,
		)

		expect(requested).toEqual({ id: note.id, outcome: 'queued', depth: 2 })
		await advanceBy(runner, 0)

		expect(jobRows(db).at(-1)).toMatchObject({ status: 'done', attempts: 1 })
		expect(level()).toMatchObject({ card: { isDraft: false, engine: 'gemini' }, failure: null })
	})
})
