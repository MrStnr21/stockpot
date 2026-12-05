// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

/*
 * How the worker records an attempt that ends with an error: on the job's row and as one warning in
 * the log. The row keeps the error's message, which can hold a provider's response, a URL with a key
 * or note text. The warning carries neither the error nor its message or name: only the job's kind, id
 * and attempt, and a reason built from fixed parts.
 */
import type { Db } from '#/server/db/client'
import { EngineError, EngineRedirectError } from '#/server/engines/contract'
import { log } from '#/server/log'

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
function safeReason(error: Error | undefined, timedOutError: Error): string {
	try {
		if (error instanceof EngineRedirectError) {
			return error.message
		}

		if (error instanceof EngineError) {
			return `The engine failed: ${error.kind}`
		}

		return error === timedOutError ? timedOutError.message : 'Unexpected error'
	} catch {
		return 'Unexpected error'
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
	/** Stored on the job. It is never logged. */
	message: string
	/** The thrown value, when it is an `Error`. */
	thrown: Error | undefined
	/** What the worker rejects the run with when its time is up. */
	timedOutError: Error
	maxAttempts: number
}

/** Queues the job again after a delay, or fails it when this was its last attempt. */
export function recordFailedAttempt(
	db: Db,
	job: JobRow,
	{ message, thrown, timedOutError, maxAttempts }: FailedAttempt,
): void {
	const fields = { ...attemptFields(job), reason: safeReason(thrown, timedOutError) }

	if (job.attempts >= maxAttempts) {
		failJob(db, { id: job.id, error: message, now: new Date() })
		log.warn('Job failed', fields)

		return
	}

	const delay = retryDelay(job.attempts)

	retryJob(db, { id: job.id, error: message, runAt: new Date(Date.now() + delay) })
	log.warn('Job attempt failed', { ...fields, retryInSeconds: delay / 1000 })
}
