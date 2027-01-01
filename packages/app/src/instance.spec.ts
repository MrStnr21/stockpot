// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { drainMicrotasks } from 'bun:jsc'
import { afterEach, beforeEach, describe, expect, it, jest, mock, spyOn } from 'bun:test'
import { briefCardFactory, deeperCardFactory } from '#tests/factories/cards'
import { categoryRowFactory } from '#tests/factories/categories'
import { noteRowFactory } from '#tests/factories/notes'
import { configuredSettingsFactory } from '#tests/factories/settings'
import { termRowFactory } from '#tests/factories/terms'
import { createTestDb } from '#tests/setup/db'
import { storeCard } from '#tests/setup/deeper'
import { advanceBy, advanceTo, jobRows } from '#tests/setup/jobs'
import { pushClient, pushRequest, stubGlobalFetch } from '#tests/setup/push'
import { eq } from 'drizzle-orm'

import { saveSubscription } from '#/features/push/server/subscriptions'
import * as instance from '#/server/db/instance'
import { explanations } from '#/server/db/schema/explanations'
import { jobs } from '#/server/db/schema/jobs'
import { notes } from '#/server/db/schema/notes'
import { pushSubscriptions } from '#/server/db/schema/push'
import { parseOutput } from '#/server/engines/contract'
import * as engines from '#/server/engines/router'
import { startRunner, stopRunner } from '#/server/jobs/runner'
import type { Runner } from '#/server/jobs/types'
import { log } from '#/server/log'

import {
	instanceBatchJob,
	instanceDeeperJob,
	instanceResearchJob,
	instanceResearchNow,
	instanceSuggester,
} from './instance'

const { db } = await createTestDb()

const start = new Date('2026-11-21T06:00:00Z')

const batchTime = '2026-11-21T06:30:00Z'

const reset = new Date('2026-11-21T07:30:00Z')

async function unexpectedCall(): Promise<never> {
	throw new Error('The batch explains brief cards')
}

function cards() {
	return db
		.select({
			noteId: explanations.noteId,
			depth: explanations.depth,
			isDraft: explanations.isDraft,
		})
		.from(explanations)
		.orderBy(explanations.noteId)
		.all()
}

describe('instance', () => {
	describe('instanceSuggester', () => {
		beforeEach(() => {
			spyOn(instance, 'instanceDb').mockResolvedValue(db)
			spyOn(engines, 'createRouter').mockImplementation(() => {
				throw new Error('Invalid command')
			})
		})

		afterEach(() => {
			mock.restore()
		})

		it('answers history when the router cannot be built', async () => {
			const { id } = await categoryRowFactory.transient({ db }).create()
			const { term } = termRowFactory.build()
			const service = await instanceSuggester()

			const answer = await service.suggest(db, {
				note: { text: term, context: null, url: null, isPrivate: false },
				history: [{ categoryId: id, meaning: '' }],
				language: configuredSettingsFactory.build().cardLanguage,
			})

			expect(answer).toEqual({
				categories: [id],
				senses: [],
				language: null,
				source: 'history',
				pending: false,
			})
			expect(engines.createRouter).not.toHaveBeenCalled()
		})
	})

	describe('nightly batch', () => {
		let runner: Runner
		let categoryId: number
		let calls: string[]
		let inFlight: number
		let peakInFlight: number
		let waitForAnswer: Promise<null> | undefined
		let draftRedoAt: Date | undefined

		beforeEach(async () => {
			jest.useFakeTimers({ now: start })
			// The services keep their database and router across runner restarts.
			db.delete(jobs).run()
			db.delete(notes).run()
			db.delete(pushSubscriptions).run()
			calls = []
			inFlight = 0
			peakInFlight = 0
			waitForAnswer = undefined
			draftRedoAt = undefined

			const card = briefCardFactory.build({ sources: [] })

			spyOn(log, 'info').mockImplementation(() => {
				// Keep the expected messages out of the test log.
			})
			spyOn(instance, 'instanceDb').mockResolvedValue(db)
			spyOn(engines, 'createRouter').mockReturnValue({
				suggest: unexpectedCall,
				research: unexpectedCall,
				async explain(input) {
					calls.push(input.note.term)
					inFlight += 1
					peakInFlight = Math.max(peakInFlight, inFlight)

					try {
						await waitForAnswer

						const result = {
							output: parseOutput(
								input.output,
								input.depth === 1 ? card : deeperCardFactory.build({ sources: [] }),
							),
							engine: 'gemini',
							model: null,
							searchSuggestions: null,
							elapsedMs: 0,
						}

						const redoAt = draftRedoAt

						draftRedoAt = undefined

						return redoAt === undefined
							? { ...result, draft: false }
							: { ...result, draft: true, redoAt }
					} finally {
						inFlight -= 1
					}
				},
			})

			const category = await categoryRowFactory.transient({ db }).create({ format: 'brief' })

			categoryId = category.id
			runner = await startRunner({
				db,
				jobs: [await instanceResearchJob(), await instanceDeeperJob()],
				schedules: [{ job: await instanceBatchJob(), at: '06:30' }],
				timeZone: () => 'UTC',
			})
		})

		afterEach(async () => {
			await stopRunner()
			jest.useRealTimers()
			mock.restore()
		})

		async function saveNote(createdAt = new Date()) {
			return noteRowFactory.transient({ db }).create({ categoryId, createdAt })
		}

		it('writes cards for ten notes in creation order, one at a time', async () => {
			const saved = await Promise.all(
				Array.from({ length: 10 }, async (_, index) =>
					saveNote(new Date(start.getTime() - index * 60_000)),
				),
			)

			await advanceTo(runner, '2026-11-21T06:29:59Z')
			expect(calls).toEqual([])

			await advanceTo(runner, batchTime)

			expect(calls).toEqual(saved.toReversed().map(({ text }) => text))
			expect(peakInFlight).toBe(1)
			expect(cards()).toEqual(saved.map(({ id }) => ({ noteId: id, depth: 1, isDraft: false })))
		})

		it('requeues a draft at the reset and replaces it with a finished card', async () => {
			const note = await saveNote()

			draftRedoAt = reset
			await advanceTo(runner, batchTime)

			expect(cards()).toEqual([{ noteId: note.id, depth: 1, isDraft: true }])
			expect(
				jobRows(db).filter(({ kind, status }) => kind === 'research' && status === 'queued'),
			).toMatchObject([{ payload: { noteId: note.id }, runAt: reset }])

			await advanceTo(runner, reset.toISOString())

			expect(cards()).toEqual([{ noteId: note.id, depth: 1, isDraft: false }])
			expect(calls).toEqual([note.text, note.text])
		})

		it('runs a research-now job ahead of the remaining batch jobs and pushes only its card', async () => {
			const browser = await pushClient()

			saveSubscription(db, browser.subscription, { locale: 'en', origin: null })
			const sent = Promise.withResolvers<null>()

			const pushes = stubGlobalFetch(() => {
				sent.resolve(null)

				return new Response(null, { status: 201 })
			})

			const first = await saveNote()
			const second = await saveNote()
			const third = await saveNote()
			const urgent = noteRowFactory.build({ categoryId })
			let urgentId = 0
			const { promise, resolve } = Promise.withResolvers<null>()

			waitForAnswer = promise

			try {
				jest.advanceTimersByTime(new Date(batchTime).getTime() - Date.now())
				drainMicrotasks()
				expect(calls).toEqual([first.text])

				// Saved after the batch ran, so only the request queues it.
				urgentId = db.insert(notes).values(urgent).returning({ id: notes.id }).get().id

				await instanceResearchNow([urgentId])
			} finally {
				resolve(null)
			}

			await runner.idle()

			expect(calls).toEqual([first.text, urgent.text, second.text, third.text])
			// The notification goes out after the job, which does not wait for it.
			await sent.promise

			expect(pushes).toHaveBeenCalledTimes(1)
			const shown = await browser.decrypt(pushRequest(pushes).body)

			expect(JSON.parse(shown)).toMatchObject({
				notification: { title: `Ready: ${urgent.text}`, tag: `ready-${urgentId}` },
			})
		})

		it('finishes a level queued before WEB-10 and requeues its draft at the reset', async () => {
			// The Ready notification reads the card view, where this sample level 1 does not fit its format.
			spyOn(log, 'warn').mockImplementation(() => {
				// Keep the expected warning out of the test log.
			})

			const note = await saveNote()

			db.update(notes).set({ status: 'read' }).where(eq(notes.id, note.id)).run()
			await storeCard(db, { noteId: note.id, depth: 1 })
			draftRedoAt = reset

			runner.enqueue(
				await instanceDeeperJob(),
				{ noteId: note.id, depth: 2, now: true },
				{ priority: 'now', runAt: new Date() },
			)
			await advanceBy(runner, 0)

			expect(cards()).toEqual([
				{ noteId: note.id, depth: 1, isDraft: false },
				{ noteId: note.id, depth: 2, isDraft: true },
			])
			expect(jobRows(db).filter(({ kind }) => kind === 'deeper')).toMatchObject([
				{ status: 'done', priority: 10, payload: { noteId: note.id, depth: 2, now: true } },
				{ status: 'queued', priority: 0, payload: { noteId: note.id, depth: 2 }, runAt: reset },
			])

			await advanceTo(runner, reset.toISOString())

			expect(cards()).toEqual([
				{ noteId: note.id, depth: 1, isDraft: false },
				{ noteId: note.id, depth: 2, isDraft: false },
			])
		})
	})
})
