// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import type { Database } from 'bun:sqlite'
import { afterEach, beforeEach, describe, expect, it, jest, spyOn, type Mock } from 'bun:test'
import { jobRowFactory } from '#tests/factories/jobs'
import { createTestDb, type TestDb } from '#tests/setup/db'
import { advanceBy, advanceTo, jobRows, succeedingHandler, type Handler } from '#tests/setup/jobs'

import { EngineError, EngineRedirectError } from '#/server/engines/contract'
import { log, type Logger } from '#/server/log'

import { createRunner } from './runner'
import type { JobDefinition, Runner } from './types'

/** Spies on the warning log and keeps the expected lines out of the spec output. */
function spyOnWarnings(): Mock<Logger['warn']> {
	return spyOn(log, 'warn').mockImplementation(() => {
		// The specs read the calls instead.
	})
}

describe('logging a failed job', () => {
	afterEach(() => {
		jest.useRealTimers()
	})

	describe('when a handler throws', () => {
		let sqlite: Database
		let db: TestDb
		let runner: Runner
		let warned: Mock<Logger['warn']>

		/** Runs the first attempt of a job whose handler throws this error, and returns the job's id. */
		async function runThrowing(thrown: Error, maxAttempts = 1): Promise<number> {
			const research: JobDefinition<object> = {
				kind: 'research',
				maxAttempts,
				run: async () => {
					throw thrown
				},
			}

			runner = createRunner({ db, jobs: [research] })

			const id = runner.enqueue(research, {})

			runner.start()
			await advanceBy(runner, 0)

			return id
		}

		beforeEach(async () => {
			jest.useFakeTimers({ now: new Date('2026-11-18T12:00:00Z') })
			warned = spyOnWarnings()
			;({ sqlite, db } = await createTestDb())
		})

		afterEach(async () => {
			warned.mockRestore()
			await runner.stop()
			sqlite.close()
		})

		it('logs the redirect reason of the OpenAI-compatible engine when a job fails', async () => {
			const redirect = new EngineRedirectError(301)
			const id = await runThrowing(redirect)

			expect(warned).toHaveBeenCalledTimes(1)
			expect(warned).toHaveBeenCalledWith('Job failed', {
				kind: 'research',
				id,
				attempt: 1,
				reason: redirect.message,
			})
		})

		it('logs no provider body, URL, key or note text', async () => {
			const id = await runThrowing(
				new Error(
					'POST https://llm.example.test/v1?api_key=sk-test-123 answered {"error":"secret note text"}',
				),
			)

			expect(warned).toHaveBeenCalledTimes(1)
			expect(warned).toHaveBeenCalledWith('Job failed', {
				kind: 'research',
				id,
				attempt: 1,
				reason: 'Unexpected error',
			})

			const logged = JSON.stringify(warned.mock.calls)

			expect(logged).not.toContain('https://')
			expect(logged).not.toContain('sk-test-123')
			expect(logged).not.toContain('secret note text')
		})

		it("logs the engine failure kind, not the provider's message", async () => {
			const id = await runThrowing(
				new EngineError({ kind: 'invalid', issues: [] }, 'The model refused: secret note text', {
					cause: new Error('secret note text'),
				}),
			)

			expect(warned).toHaveBeenCalledTimes(1)
			expect(warned).toHaveBeenCalledWith('Job failed', {
				kind: 'research',
				id,
				attempt: 1,
				reason: 'The engine failed: invalid',
			})
			expect(JSON.stringify(warned.mock.calls)).not.toContain('secret note text')
		})

		it('does not log the name of the thrown error', async () => {
			const thrown = new Error('The request failed')

			thrown.name = 'sktest123secretkey'

			const id = await runThrowing(thrown)

			expect(warned).toHaveBeenCalledTimes(1)
			expect(warned).toHaveBeenCalledWith('Job failed', {
				kind: 'research',
				id,
				attempt: 1,
				reason: 'Unexpected error',
			})
			expect(JSON.stringify(warned.mock.calls)).not.toContain('sktest123secretkey')
		})

		it('fails a job whose error has a symbol for a name', async () => {
			const thrown = new Error('The request failed')

			Object.defineProperty(thrown, 'name', { value: Symbol('secret') })

			const id = await runThrowing(thrown)

			expect(jobRows(db)[0]).toMatchObject({
				id,
				status: 'failed',
				lastError: 'The request failed',
			})
			expect(warned).toHaveBeenCalledTimes(1)
			expect(warned).toHaveBeenCalledWith('Job failed', {
				kind: 'research',
				id,
				attempt: 1,
				reason: 'Unexpected error',
			})
		})

		it.each([
			[
				'an engine error whose kind cannot be read',
				() => {
					const thrown = new EngineError({ kind: 'auth' }, 'The request failed')

					Object.defineProperty(thrown, 'kind', {
						get() {
							throw new Error('secret note text')
						},
					})

					return thrown
				},
			],
			[
				'a redirect error whose message can be read only once',
				() => {
					const thrown = new EngineRedirectError(301)
					let read = false

					Object.defineProperty(thrown, 'message', {
						get() {
							if (read) {
								throw new Error('secret note text')
							}

							read = true

							return 'The request failed'
						},
					})

					return thrown
				},
			],
			[
				'an error that revokes itself once it is read',
				() => {
					const { proxy, revoke } = Proxy.revocable(new Error('The request failed'), {
						// The worker reads only the message; checking the type goes through the prototype.
						get(target, property) {
							revoke()

							return property === 'message' ? target.message : undefined
						},
					})

					return proxy
				},
			],
		])('fails a job that threw %s and logs it once', async (_case, makeThrown) => {
			const id = await runThrowing(makeThrown())

			expect(jobRows(db)).toMatchObject([{ id, status: 'failed', lastError: 'The request failed' }])
			expect(warned).toHaveBeenCalledTimes(1)
			expect(warned).toHaveBeenCalledWith('Job failed', {
				kind: 'research',
				id,
				attempt: 1,
				reason: 'Unexpected error',
			})
		})

		it('logs each retried attempt with its delay', async () => {
			const id = await runThrowing(new Error('The engine timed out'), 2)
			const fields = { kind: 'research', id, reason: 'Unexpected error' }

			expect(warned).toHaveBeenCalledTimes(1)
			expect(warned).toHaveBeenLastCalledWith('Job attempt failed', {
				...fields,
				attempt: 1,
				retryInSeconds: 30,
			})

			// Bun's fake clock can move a millisecond while the handler settles, so step past the retry.
			await advanceTo(runner, '2026-11-18T12:00:31Z')

			expect(warned).toHaveBeenCalledTimes(2)
			expect(warned).toHaveBeenLastCalledWith('Job failed', { ...fields, attempt: 2 })
		})
	})

	describe('with queued jobs that cannot run', () => {
		let sqlite: Database
		let db: TestDb
		let runner: Runner
		let run: Handler<object>
		let warned: Mock<Logger['warn']>

		beforeEach(async () => {
			jest.useFakeTimers({ now: new Date('2026-11-18T12:00:00Z') })
			warned = spyOnWarnings()
			;({ sqlite, db } = await createTestDb())
			run = succeedingHandler()

			const research: JobDefinition<object> = { kind: 'research', maxAttempts: 2, run }

			const queued = jobRowFactory
				.transient({ db })
				.params({ status: 'queued', runAt: new Date('2026-11-18T12:00:00Z') })

			await queued.create({ kind: 'research', attempts: 2, lastError: 'secret note text' })
			await queued.create({ kind: 'unregistered' })

			runner = createRunner({ db, jobs: [research] })
			runner.start()
			await advanceBy(runner, 0)
		})

		afterEach(async () => {
			warned.mockRestore()
			await runner.stop()
			sqlite.close()
		})

		it('logs a job out of attempts without its stored error', () => {
			expect(run).not.toHaveBeenCalled()
			expect(warned).toHaveBeenCalledTimes(2)
			expect(warned).toHaveBeenCalledWith('Job failed', {
				kind: 'research',
				id: jobRows(db)[0]?.id,
				attempt: 3,
				reason: 'Out of attempts after an interrupted run',
			})
			expect(JSON.stringify(warned.mock.calls)).not.toContain('secret note text')
			expect(jobRows(db)[0]).toMatchObject({ status: 'failed', lastError: 'secret note text' })
		})

		it('logs a job of a kind with no handler', () => {
			expect(warned).toHaveBeenCalledWith('Job failed', {
				kind: 'unregistered',
				id: jobRows(db)[1]?.id,
				attempt: 1,
				reason: 'No handler is registered for this kind',
			})
			expect(jobRows(db)[1]).toMatchObject({
				status: 'failed',
				lastError: 'No handler is registered for the job kind "unregistered"',
			})
		})
	})
})
