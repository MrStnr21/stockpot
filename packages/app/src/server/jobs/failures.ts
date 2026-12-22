// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

/*
 * How the worker records an attempt that ends with an error: on the job's row and as one warning in
 * the log. The row keeps the error's message, which can hold a provider's response, a URL with a key
 * or note text. The warning carries the job's kind, id and attempt, and a reason built from fixed parts.
 */
import type { Db } from '#/server/db/client'
import { EngineError, EngineRedirectError } from '#/server/engines/contract'
import { NoEngineError } from '#/server/engines/no-engine'
import { log } from '#/server/log'

import { NoCategoryError } from './no-category'
import { failJob, retryJob, type JobRow } from './queue'

const firstRetryDelay = 30_000

const longestRetryDelay = 3_600_000

/** How long to wait before running a job again after its nth failed attempt: 30 s, doubling, at most an hour. */
export function retryDelay(attempt: number): number {
	return Math.min(firstRetryDelay * 2 ** (attempt - 1), longestRetryDelay)
}

/** What each warning says about its job. */
function attemptFields(job: JobRow) {
	return { kind: job.kind, id: job.id, attempt: job.attempts }
}

// A thrown object can throw again when it is read, and that must not stop the job being recorded.
function safeFailure(error: Error | undefined, timedOutError: Error) {
	let retry = true

	try {
		if (error instanceof NoEngineError || error instanceof NoCategoryError) {
			retry = false

			return { reason: error.message, retry }
		}

		if (error instanceof EngineRedirectError) {
			return { reason: error.message, retry }
		}

		if (error instanceof EngineError) {
			// A rejected key needs the owner: a retry would be rejected again.
			return { reason: `The engine failed: ${error.kind}`, retry: error.kind !== 'auth' }
		}

		return { reason: error === timedOutError ? timedOutError.message : 'Unexpected error', retry }
	} catch {
		return { reason: 'Unexpected error', retry }
	}
}

/** Fails a job without a run: `error` is stored on the job and `reason` is logged. */
export function failWithoutRunning(
	db: Db,
	job: JobRow,
	{
		error,
		reason,
	}: {
		error: string
		reason: 'No handler is registered for this kind' | 'Out of attempts after an interrupted run'
	},
): void {
	failJob(db, { id: job.id, error, now: new Date() })
	log.warn('Job failed', { ...attemptFields(job), reason })
}

/** An attempt that threw or ran out of time. */
export interface FailedAttempt {
	/** Stored on the job. The warning uses a separate, fixed reason. */
	message: string
	/** The thrown value, when it is an `Error`. */
	thrown: Error | undefined
	/** What the worker rejects the run with when its time is up. */
	timedOutError: Error
	maxAttempts: number
}

/**
 * Queues the job again after a delay, or fails it when no engine can take the call, no
 * category is left, an engine rejected its key, or attempts run out.
 */
export function recordFailedAttempt(
	db: Db,
	job: JobRow,
	{ message, thrown, timedOutError, maxAttempts }: FailedAttempt,
): void {
	const { reason, retry } = safeFailure(thrown, timedOutError)
	const fields = { ...attemptFields(job), reason }

	if (!retry || job.attempts >= maxAttempts) {
		failJob(db, { id: job.id, error: message, now: new Date() })
		log.warn('Job failed', fields)

		return
	}

	const delay = retryDelay(job.attempts)

	retryJob(db, { id: job.id, error: message, runAt: new Date(Date.now() + delay) })
	log.warn('Job attempt failed', { ...fields, retryInSeconds: delay / 1000 })
}
