// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import type { Db } from '#/server/db/client'
import { log } from '#/server/log'

import { failWithoutRunning, recordFailedAttempt } from './failures'
import {
	claimNextJob,
	finishJob,
	nextRunAt,
	requeueInterrupted,
	type JobRow,
	type Queryable,
} from './queue'
import { catchUpDailyRun, planDailyRun, type Plan } from './schedules'
import type { JobDefinition } from './types'

/** A database error the worker hit, and how long it waits before it tries again. */
interface Failure {
	error: string
	at: Date
	delay: number
}

/** The runner's state, shared by the worker's functions and the runner. */
export interface Worker {
	db: Db
	handlers: Map<string, JobDefinition<never>>
	/** Each scheduled kind's plan. */
	plans: Map<string, Plan>
	timeZone: () => string
	running: boolean
	initializing: boolean
	stopping: AbortController
	/** The one timer, set for the earliest queued run time. */
	timer?: ReturnType<typeof setTimeout>
	/** Set while the worker works through due jobs. */
	draining?: Promise<void>
	/** Set from a database error until the worker next gets through the queue. */
	failure?: Failure
	/** Calls still in flight, including ones the queue timed out. */
	pending: Map<Promise<void>, string>
}

const defaultMaxAttempts = 5

const defaultTimeout = 30 * 60_000

const firstFailureDelay = 30_000

const longestFailureDelay = 300_000

// A timer fires at once when its delay does not fit a signed 32-bit integer (about 24.8 days).
const longestTimer = 2 ** 31 - 1

async function execute(worker: Worker, job: JobRow) {
	const handler = worker.handlers.get(job.kind)

	if (handler === undefined) {
		failWithoutRunning(worker.db, job, {
			error: `No handler is registered for the job kind "${job.kind}"`,
			reason: 'No handler is registered for this kind',
		})

		return
	}

	const maxAttempts = handler.maxAttempts ?? defaultMaxAttempts

	// Only a run that restarts interrupted gets here: it ran out of attempts without failing.
	if (job.attempts > maxAttempts) {
		// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- SAFETY: enqueue stored this payload for this kind.
		handler.outOfAttempts?.(job.payload as never)
		failWithoutRunning(worker.db, job, {
			error: job.lastError ?? 'Out of attempts',
			reason: 'Out of attempts after an interrupted run',
		})

		return
	}

	const { stopping } = worker
	const timeout = handler.timeout ?? defaultTimeout
	const timedOut = new AbortController()
	const { promise: expired, reject: expire } = Promise.withResolvers<never>()
	const signal = AbortSignal.any([stopping.signal, timedOut.signal])
	const timedOutError = new Error(`Timed out after ${timeout / 1000} s`)

	// A handler that never settles is left behind when its time is up, so it cannot stall the queue.
	const timer = setTimeout(() => {
		timedOut.abort()
		expire(timedOutError)
	}, timeout)

	try {
		// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- SAFETY: enqueue stored this payload for this kind.
		const run = handler.run(job.payload as never, { id: job.id, attempt: job.attempts, signal })

		const settled = run.then(
			() => {
				worker.pending.delete(settled)
			},
			() => {
				worker.pending.delete(settled)
			},
		)

		worker.pending.set(settled, job.kind)

		await Promise.race([run, expired])
	} catch (error) {
		// The row stays running, so the next start requeues it as it would after a crash.
		if (stopping.signal.aborted) {
			return
		}

		// Checked once, before the message is read: a thrown object can change once it is read.
		const thrown = error instanceof Error ? error : undefined

		recordFailedAttempt(worker.db, job, {
			// oxlint-disable-next-line configg/prefer-template-coercion -- A thrown value may be a symbol, and a template literal throws on one.
			message: thrown === undefined ? String(error) : thrown.message,
			thrown,
			timedOutError,
			maxAttempts,
		})

		return
	} finally {
		clearTimeout(timer)
	}

	finishJob(worker.db, job.id, new Date())
}

function claimAndPlan(worker: Worker, db: Queryable) {
	const now = new Date()
	const job = claimNextJob(db, now)
	const plan = job === undefined ? undefined : worker.plans.get(job.kind)

	if (job === undefined || plan === undefined) {
		return job
	}

	const timeZone = worker.timeZone()
	const claimed = catchUpDailyRun(db, { job, plan }, { timeZone, now })

	planDailyRun(db, plan, { timeZone, now, claimed })

	return claimed
}

/*
 * Claims the next due job and, for a schedule, plans the next day's run in one transaction, so that a
 * crash or a throw, such as an invalid time or time zone from settings, neither leaves the row
 * running nor loses the plan.
 */
function claim(worker: Worker) {
	return worker.running ? worker.db.transaction((tx) => claimAndPlan(worker, tx)) : undefined
}

async function drain(worker: Worker) {
	for (let job = claim(worker); job !== undefined; job = claim(worker)) {
		// oxlint-disable-next-line no-await-in-loop -- One worker runs one job at a time (D2).
		await execute(worker, job)
	}
}

/**
 * Sets the one timer for the earliest queued job. It does nothing while the worker drains or backs off
 * after an error: the worker plans its next wake-up itself when it is done.
 */
export function planWake(worker: Worker): void {
	if (!worker.running || worker.draining !== undefined || worker.failure !== undefined) {
		return
	}

	// Read first: a failed read keeps the timer that is already set.
	const runAt = nextRunAt(worker.db)

	clearTimeout(worker.timer)
	delete worker.timer

	if (runAt !== undefined) {
		const delay = Math.min(Math.max(runAt.getTime() - Date.now(), 0), longestTimer)

		worker.timer = setTimeout(() => {
			work(worker)
		}, delay)
	}
}

function work(worker: Worker) {
	delete worker.timer

	if (!worker.running || worker.draining !== undefined) {
		return
	}

	worker.draining = drainSafely(worker).finally(() => {
		delete worker.draining
		resume(worker)
	})
}

/*
 * A database error, such as a full disk or a read-only file, must not become a loop of failed claims:
 * the worker logs it, keeps it for the health check and wakes again only after a delay that starts at
 * 30 s and doubles up to 5 minutes. Getting through the queue without an error clears it.
 */
function recordFailure(worker: Worker, error: Error) {
	const delay =
		worker.failure === undefined
			? firstFailureDelay
			: Math.min(worker.failure.delay * 2, longestFailureDelay)

	const cause = error.cause instanceof Error ? ` (${error.cause.message})` : ''

	worker.failure = { error: `${error.message}${cause}`, at: new Date(), delay }
	log.error(`The job runner hit an error and tries again in ${delay / 1000} s`, { error })
}

async function drainSafely(worker: Worker) {
	try {
		if (worker.initializing) {
			initialize(worker)
		}

		await drain(worker)
		delete worker.failure
	} catch (error) {
		// oxlint-disable-next-line configg/prefer-template-coercion -- A thrown value may be a symbol, and a template literal throws on one.
		recordFailure(worker, error instanceof Error ? error : new Error(String(error)))
	}
}

/** Plans the next wake-up once the worker has drained, after a delay when it hit an error. */
function resume(worker: Worker) {
	try {
		planWake(worker)
	} catch (error) {
		// oxlint-disable-next-line configg/prefer-template-coercion -- A thrown value may be a symbol, and a template literal throws on one.
		recordFailure(worker, error instanceof Error ? error : new Error(String(error)))
	}

	const { failure } = worker

	if (worker.running && failure !== undefined) {
		worker.timer = setTimeout(() => {
			work(worker)
		}, failure.delay)
	}
}

export function planSchedules(worker: Worker): void {
	const now = new Date()
	const timeZone = worker.timeZone()

	for (const plan of worker.plans.values()) {
		planDailyRun(worker.db, plan, { timeZone, now })
	}

	planWake(worker)
}

function initialize(worker: Worker) {
	requeueInterrupted(worker.db)
	planSchedules(worker)
	worker.initializing = false
}

export function startWorker(worker: Worker, retryStart: boolean): void {
	if (worker.running) {
		return
	}

	if (worker.draining !== undefined || worker.pending.size > 0) {
		throw new Error('The previous job handler is still running')
	}

	worker.running = true
	worker.initializing = true
	worker.stopping = new AbortController()

	try {
		initialize(worker)
	} catch (error) {
		if (!retryStart) {
			worker.running = false
			throw error
		}

		// oxlint-disable-next-line configg/prefer-template-coercion -- A thrown value may be a symbol, and a template literal throws on one.
		recordFailure(worker, error instanceof Error ? error : new Error(String(error)))
		resume(worker)
	}
}
