// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import {
	afterEach,
	beforeEach,
	describe,
	expect,
	it,
	mock,
	setSystemTime,
	spyOn,
	type Mock,
} from 'bun:test'
import { createTestDb } from '#tests/setup/db'

import { engineRuns } from '#/server/db/schema/jobs'
import { log, type Logger } from '#/server/log'
import { markErased } from '#/server/owner-data/erasure'

import type { EngineResult } from './contract'
import { oneAtATime, recordRun, type Line } from './runs'

describe('runs', () => {
	describe('recordRun', () => {
		it('drops bookkeeping for a call started before erase', async () => {
			const { sqlite, db } = await createTestDb()
			const { promise, resolve } = Promise.withResolvers<string>()
			const record = { db, engine: 'gemini', task: 'suggest', jobId: null } as const
			const now = new Date()

			try {
				setSystemTime(new Date(now.getTime() + 1))
				const pending = recordRun(record, async () => promise)
				setSystemTime(now)
				markErased(db, now)
				resolve('answer')
				await pending
				expect(db.select().from(engineRuns).all()).toEqual([])

				setSystemTime(new Date(now.getTime() + 1))
				await recordRun(record, async () => promise)
				expect(db.select().from(engineRuns).all()).toHaveLength(1)
			} finally {
				setSystemTime()
				sqlite.close()
			}
		})

		describe('with a database that cannot take the row', () => {
			let logged: Mock<Logger['error']>
			let result: EngineResult<string>

			beforeEach(async () => {
				const { sqlite, db } = await createTestDb()

				logged = spyOn(log, 'error').mockImplementation(() => {
					// The spec checks the call; the message would only clutter the output.
				})
				sqlite.close()
				result = await recordRun(
					{ db, engine: 'agent-command', task: 'suggest', jobId: null },
					async () => 'the answer',
				)
			})

			afterEach(() => {
				logged.mockRestore()
			})

			it("keeps the call's answer and logs the lost row", () => {
				expect(result).toMatchObject({ output: 'the answer', engine: 'agent-command' })
				expect(logged).toHaveBeenCalledTimes(1)
			})
		})
	})

	describe('oneAtATime', () => {
		it('does not start a queued call aborted as its turn arrives', async () => {
			const controller = new AbortController()
			const line = oneAtATime()
			const call = mock(async () => 'answer')
			const ready = line(controller.signal, call)

			queueMicrotask(() => {
				controller.abort()
			})
			await ready.catch(() => null)

			await expect(ready).rejects.toThrow()
			expect(call).not.toHaveBeenCalled()
		})

		describe('with a call that leaves the line while it waits', () => {
			const reason = new Error('No longer needed')
			let events: string[]
			let left: Error | null

			beforeEach(async () => {
				events = []

				const inTurn: Line = oneAtATime()
				const controller = new AbortController()
				const { promise: firstDone, resolve: finishFirst } = Promise.withResolvers<null>()

				const first = inTurn(undefined, async () => {
					events.push('first starts')
					await firstDone
					events.push('first ends')
				})

				const second = inTurn(controller.signal, async () => {
					events.push('second runs')
				})

				const third = inTurn(undefined, async () => {
					events.push('third runs')
				})

				controller.abort(reason)

				try {
					await second
					left = null
				} catch (error) {
					left = error instanceof Error ? error : null
				}

				events.push('second left')
				finishFirst(null)
				await Promise.all([first, third])
			})

			it('rejects it with the reason at once, before the call ahead finishes', () => {
				expect(left).toBe(reason)
				expect(events.indexOf('second left')).toBeLessThan(events.indexOf('first ends'))
			})

			it('never runs it and keeps the rest in order', () => {
				const ran = events.filter((event) => event !== 'second left')

				expect(ran).toEqual(['first starts', 'first ends', 'third runs'])
			})
		})
	})
})
