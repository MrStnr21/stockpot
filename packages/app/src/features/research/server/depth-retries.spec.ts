// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { afterEach, beforeEach, describe, expect, it, jest, spyOn } from 'bun:test'
import { storedBody } from '#tests/factories/card-bodies'
import { explanationRowFactory } from '#tests/factories/explanations'
import { noteRowFactory } from '#tests/factories/notes'
import { configuredSettingsFactory } from '#tests/factories/settings'
import { advanceBy, advanceTo, jobRows } from '#tests/setup/jobs'
import { limitedUntil, startResearch, type ResearchHarness } from '#tests/setup/research'

import { explanations } from '#/server/db/schema/explanations'
import { EngineError } from '#/server/engines/contract'
import { defaultEngines } from '#/server/engines/settings'
import { log } from '#/server/log'

import { readCardView } from './card-view'

const start = new Date('2026-11-20T10:00:00Z')

const inAnHour = new Date('2026-11-20T11:00:00Z')

describe('deeper job retries', () => {
	let harness: ResearchHarness
	let engines: ReturnType<typeof defaultEngines>

	beforeEach(async () => {
		jest.useFakeTimers({ now: start })
		;({ engines } = configuredSettingsFactory.build())
		harness = await startResearch(undefined, () => engines)
	})

	afterEach(async () => {
		await harness.runner.stop()
		jest.useRealTimers()
	})

	async function noteWithCard() {
		const note = await noteRowFactory.transient({ db: harness.db }).create({ status: 'read' })
		const row = explanationRowFactory.build({ noteId: note.id, depth: 1, format: 'brief' })

		row.body = storedBody('brief', 1)
		harness.db.insert(explanations).values(row).run()

		return note
	}

	function secondLevelFailure(noteId: number) {
		return readCardView(harness.db, { get: () => null }, { noteId, now: new Date() })?.levels[1]
			.failure
	}

	it('fails once without an engine and leaves the first card and note status', async () => {
		engines = defaultEngines()
		const note = await noteWithCard()

		await harness.deepen(note.id, 2)

		expect(jobRows(harness.db)).toMatchObject([
			{
				status: 'failed',
				attempts: 1,
				lastError:
					'No engine is configured for explain. Set one up on the Engines page in Settings.',
			},
		])
		expect(harness.cardsOf(note.id)).toMatchObject([{ depth: 1 }])
		expect(harness.statusOf(note.id)).toBe('read')
		expect(secondLevelFailure(note.id)).toMatchObject({
			kind: 'error',
			cause: 'no_engine',
			attempts: 1,
		})
	})

	it('requeues a now job at the reset with its priority and writes the level then', async () => {
		const note = await noteWithCard()
		harness.gemini.failure = limitedUntil(inAnHour)
		harness.openAi.failure = limitedUntil(inAnHour)

		await harness.deepen(note.id, 2)

		expect(harness.statusOf(note.id)).toBe('read')
		expect(harness.cardsOf(note.id)).toMatchObject([{ depth: 1 }])
		expect(harness.laterDeeper).toHaveBeenCalledWith(
			{ noteId: note.id, depth: 2, now: true },
			inAnHour,
		)
		expect(jobRows(harness.db)).toMatchObject([
			{ status: 'done', attempts: 1 },
			{ status: 'queued', attempts: 0, priority: 10, runAt: inAnHour },
		])

		harness.gemini.failure = null
		await advanceTo(harness.runner, inAnHour.toISOString())

		expect(harness.cardsOf(note.id)).toMatchObject([{ depth: 1 }, { depth: 2, isDraft: false }])
		expect(jobRows(harness.db)).toMatchObject([{ status: 'done' }, { status: 'done' }])
		expect(harness.notify).toHaveBeenCalledWith({ noteId: note.id })
	})

	describe('when every engine rejects its key', () => {
		let warn: ReturnType<typeof spyOn<typeof log, 'warn'>>

		beforeEach(() => {
			warn = spyOn(log, 'warn').mockImplementation(() => {
				// Keep the expected warnings out of the test log.
			})
			harness.gemini.failure = new EngineError({ kind: 'auth' }, 'The key was rejected')
			harness.openAi.failure = new EngineError({ kind: 'auth' }, 'The key was rejected')
		})

		afterEach(() => {
			warn.mockRestore()
		})

		it('fails once without writing the level or changing the note status', async () => {
			const note = await noteWithCard()

			await harness.deepen(note.id, 2)
			const jobs = jobRows(harness.db)

			expect(harness.cardsOf(note.id)).toMatchObject([{ depth: 1 }])
			expect(harness.statusOf(note.id)).toBe('read')
			expect(jobs).toMatchObject([
				{ status: 'failed', attempts: 1, lastError: 'The engine failed: auth' },
			])
			expect(secondLevelFailure(note.id)).toMatchObject({ kind: 'auth', cause: null, attempts: 1 })
			expect(harness.gemini.calls).toHaveLength(1)
			expect(harness.openAi.calls).toHaveLength(1)

			await advanceBy(harness.runner, 3_600_000)

			expect(harness.gemini.calls).toHaveLength(1)
			expect(harness.openAi.calls).toHaveLength(1)
			expect(warn.mock.calls).toEqual([
				[
					'Job failed',
					{ kind: 'deeper', id: jobs[0].id, attempt: 1, reason: 'The engine failed: auth' },
				],
			])
		})
	})

	it('fails with a rejected key when the primary rejects and the fallback is limited', async () => {
		const note = await noteWithCard()
		harness.gemini.failure = new EngineError({ kind: 'auth' }, 'The key was rejected')
		harness.openAi.failure = limitedUntil(inAnHour)

		await harness.deepen(note.id, 2)

		expect(jobRows(harness.db)).toMatchObject([
			{ status: 'failed', attempts: 1, lastError: 'The engine failed: auth' },
		])
		expect(harness.laterDeeper).not.toHaveBeenCalled()
		expect(harness.openAi.calls).toHaveLength(1)
		expect(harness.cardsOf(note.id)).toMatchObject([{ depth: 1 }])
		expect(secondLevelFailure(note.id)).toMatchObject({ kind: 'auth', cause: null, attempts: 1 })
	})

	it('fails with a rejected key when the primary rejects and the fallback times out', async () => {
		const note = await noteWithCard()
		harness.gemini.failure = new EngineError({ kind: 'auth' }, 'The key was rejected')
		harness.openAi.failure = new EngineError({ kind: 'timeout', afterMs: 1000 }, 'No answer')

		await harness.deepen(note.id, 2)

		expect(jobRows(harness.db)).toMatchObject([
			{ status: 'failed', attempts: 1, lastError: 'The engine failed: auth' },
		])
		expect(harness.gemini.calls).toHaveLength(1)
		expect(harness.openAi.calls).toHaveLength(1)
		expect(secondLevelFailure(note.id)).toMatchObject({
			kind: 'auth',
			cause: null,
			attempts: 1,
			engine: null,
		})

		await advanceBy(harness.runner, 3_600_000)

		expect(harness.gemini.calls).toHaveLength(1)
		expect(harness.openAi.calls).toHaveLength(1)
	})

	it('waits for the reset when the primary is limited and the fallback rejects its key', async () => {
		const note = await noteWithCard()
		harness.gemini.failure = limitedUntil(inAnHour)
		harness.openAi.failure = new EngineError({ kind: 'auth' }, 'The key was rejected')

		await harness.deepen(note.id, 2)

		expect(harness.laterDeeper).toHaveBeenCalledWith(
			{ noteId: note.id, depth: 2, now: true },
			inAnHour,
		)
		expect(harness.openAi.calls).toHaveLength(1)
		expect(jobRows(harness.db)).toMatchObject([
			{ status: 'done', attempts: 1 },
			{ status: 'queued', attempts: 0, runAt: inAnHour },
		])
		expect(secondLevelFailure(note.id)).toBeNull()
	})

	it('writes the final level when the primary rejects its key and the fallback succeeds', async () => {
		const note = await noteWithCard()
		harness.gemini.failure = new EngineError({ kind: 'auth' }, 'The key was rejected')

		await harness.deepen(note.id, 2)

		expect(harness.openAi.calls).toHaveLength(1)
		expect(harness.cardsOf(note.id)).toMatchObject([{ depth: 1 }, { depth: 2, isDraft: false }])
		expect(secondLevelFailure(note.id)).toBeNull()
	})

	it('retries an invalid answer and fails the job after the third attempt, leaving the status', async () => {
		const note = await noteWithCard()

		harness.gemini.failure = new EngineError({ kind: 'invalid', issues: ['steps'] }, note.text)
		await harness.deepen(note.id, 2)
		await advanceBy(harness.runner, 30_000)
		await advanceBy(harness.runner, 60_000)

		expect(harness.gemini.calls).toHaveLength(3)
		expect(harness.cardsOf(note.id)).toMatchObject([{ depth: 1 }])
		expect(harness.statusOf(note.id)).toBe('read')
		expect(jobRows(harness.db)).toMatchObject([
			{ status: 'failed', attempts: 3, lastError: 'The engine failed: invalid' },
		])
		expect(secondLevelFailure(note.id)).toMatchObject({ kind: 'invalid', cause: null, attempts: 3 })
	})
})
