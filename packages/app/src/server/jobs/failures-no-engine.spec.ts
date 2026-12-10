// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { afterEach, beforeEach, describe, expect, it, jest, spyOn } from 'bun:test'
import { createTestDb } from '#tests/setup/db'
import { advanceBy, jobRows } from '#tests/setup/jobs'

import { EngineError } from '#/server/engines/contract'
import { NoEngineError } from '#/server/engines/no-engine'
import { log } from '#/server/log'

import { createRunner } from './runner'
import type { JobDefinition } from './types'

async function runThrowing(thrown: Error) {
	const { sqlite, db } = await createTestDb()

	const research: JobDefinition<object> = {
		kind: 'research',
		maxAttempts: 5,
		run: async () => {
			throw thrown
		},
	}

	const runner = createRunner({ db, jobs: [research] })
	const id = runner.enqueue(research, {})
	runner.start()

	try {
		await advanceBy(runner, 0)

		return { id, jobs: jobRows(db) }
	} finally {
		await runner.stop()
		sqlite.close()
	}
}

describe('recordFailedAttempt', () => {
	let warned: ReturnType<typeof spyOn<typeof log, 'warn'>>

	beforeEach(() => {
		jest.useFakeTimers({ now: new Date('2026-11-18T12:00:00Z') })
		warned = spyOn(log, 'warn').mockImplementation(() => {
			// The specs read the calls instead.
		})
	})

	afterEach(() => {
		warned.mockRestore()
		jest.useRealTimers()
	})

	it('fails on the first missing engine and logs its fixed reason once', async () => {
		const message =
			'No engine is configured for explain. Set one up on the Engines page in Settings.'

		const { id, jobs } = await runThrowing(new NoEngineError('explain'))

		expect(jobs).toMatchObject([{ id, status: 'failed', attempts: 1, lastError: message }])
		expect(warned.mock.calls).toEqual([
			['Job failed', { kind: 'research', id, attempt: 1, reason: message }],
		])
	})

	it('still retries a plain error even if it has the same message', async () => {
		const message =
			'No engine is configured for explain. Set one up on the Engines page in Settings.'

		const { id, jobs } = await runThrowing(new Error(message))

		expect(jobs).toMatchObject([{ id, status: 'queued', attempts: 1, lastError: message }])
		expect(warned.mock.calls).toEqual([
			[
				'Job attempt failed',
				{ kind: 'research', id, attempt: 1, reason: 'Unexpected error', retryInSeconds: 30 },
			],
		])
	})

	it('fails on the first rejected key and logs its fixed reason once', async () => {
		const reason = 'The engine failed: auth'
		const { id, jobs } = await runThrowing(new EngineError({ kind: 'auth' }, 'Gemini answered 401'))

		expect(jobs).toMatchObject([{ id, status: 'failed', attempts: 1 }])
		expect(warned.mock.calls).toEqual([
			['Job failed', { kind: 'research', id, attempt: 1, reason }],
		])
	})

	it('still retries an engine timeout', async () => {
		const timedOut = new EngineError({ kind: 'timeout', afterMs: 1000 }, 'Timed out')
		const { id, jobs } = await runThrowing(timedOut)

		expect(jobs).toMatchObject([{ id, status: 'queued', attempts: 1 }])
	})
})
