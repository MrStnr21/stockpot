// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { log } from '#/server/log'

import { insertJob } from './queue'
import { toPlan } from './schedules'
import type { JobDefinition, Runner, RunnerHealth, RunnerOptions } from './types'
import { planSchedules, planWake, startWorker, type Worker } from './worker'

const stopWait = 10_000

async function workerIdle(worker: Worker): Promise<void> {
	await worker.draining

	if (!worker.running) {
		await Promise.all(worker.pending.keys())
	}
}

async function settlesWithin(promise: Promise<void>, milliseconds: number) {
	const { promise: late, resolve } = Promise.withResolvers<boolean>()

	const timer = setTimeout(() => {
		resolve(false)
	}, milliseconds)

	const settled = await Promise.race([promise.then(() => true), late])

	clearTimeout(timer)

	return settled
}

/*
 * Takes no new job, aborts the one in hand and waits up to 10 s for any handlers still in flight.
 */
async function stopWorker(worker: Worker): Promise<boolean> {
	worker.running = false
	clearTimeout(worker.timer)
	delete worker.timer
	worker.stopping.abort()

	const settled = await settlesWithin(workerIdle(worker), stopWait)

	if (!settled) {
		log.warn('Job handlers are still running after the runner stopped', {
			kinds: [...new Set(worker.pending.values())],
		})
	}

	return settled
}

function registerJobs(jobs: readonly JobDefinition<never>[]) {
	const handlers = new Map<string, JobDefinition<never>>()

	for (const job of jobs) {
		if (handlers.has(job.kind)) {
			throw new Error(`The job kind "${job.kind}" is registered twice`)
		}

		handlers.set(job.kind, job)
	}

	return handlers
}

/**
 * The job runner (D2): one worker in the server process takes the next due job in priority order.
 * It sleeps on one timer set for the earliest queued run time and wakes when a job is enqueued, so
 * it never polls.
 */
export function createRunner({
	db,
	jobs = [],
	schedules = [],
	timeZone = () => Temporal.Now.timeZoneId(),
	retryStart = false,
}: RunnerOptions): Runner {
	const worker: Worker = {
		db,
		handlers: registerJobs([...jobs, ...schedules.map((schedule) => schedule.job)]),
		plans: new Map(schedules.map((schedule) => [schedule.job.kind, toPlan(schedule)])),
		timeZone,
		running: false,
		initializing: false,
		stopping: new AbortController(),
		pending: new Map(),
	}

	return {
		enqueue(job, payload, { priority = 'batch', runAt = new Date() } = {}) {
			if (worker.handlers.get(job.kind) !== job) {
				throw new Error(`The job kind "${job.kind}" is not registered with the runner`)
			}

			if (worker.plans.has(job.kind)) {
				throw new Error(`The job kind "${job.kind}" is queued by its schedule`)
			}

			const id = insertJob(db, { kind: job.kind, payload, priority, runAt })

			planWake(worker)

			return id
		},

		start() {
			startWorker(worker, retryStart)
		},

		async stop() {
			return stopWorker(worker)
		},

		async idle() {
			await workerIdle(worker)
		},

		refreshSchedules() {
			planSchedules(worker)
		},

		health(): RunnerHealth {
			const { failure } = worker

			return failure === undefined
				? { status: 'healthy' }
				: { status: 'failing', lastError: failure.error, failedAt: failure.at }
		},
	}
}

/** The runner this process started, if any (D2: one per process). */
interface ProcessRunner {
	runner?: Runner
	/** Set while that runner stops; a start waits for it. */
	stopping?: Promise<boolean>
	/** The bounded stop ended, but handlers may still write until this resolves. */
	settling?: Promise<void>
}

const thisProcess: ProcessRunner = {}

/** Starts the one runner of this process; src/boot.ts calls it at startup. */
export async function startRunner(options: RunnerOptions): Promise<Runner> {
	await thisProcess.stopping
	await thisProcess.settling

	if (thisProcess.runner !== undefined) {
		throw new Error('The job runner has already started')
	}

	const runner = createRunner(options)

	runner.start()
	thisProcess.runner = runner

	return runner
}

/**
 * Stops the runner on shutdown and waits for the job in hand. The runner counts as started until it
 * has stopped, so a new runner never requeues a job the old one is still running.
 */
export async function stopRunner(): Promise<boolean> {
	const { runner } = thisProcess

	if (runner !== undefined && thisProcess.stopping === undefined) {
		thisProcess.stopping = runner
			.stop()
			.then((settled) => {
				if (!settled) {
					thisProcess.settling = runner.idle().finally(() => {
						delete thisProcess.settling
					})
				}

				return settled
			})
			.finally(() => {
				delete thisProcess.runner
				delete thisProcess.stopping
			})
	}

	return (await thisProcess.stopping) ?? thisProcess.settling === undefined
}

/**
 * The runner this process started, for the health check, or `undefined` before the start and after
 * a stop. Routes share this module with src/boot.ts, because the build bundles it once.
 */
export function currentRunner(): Runner | undefined {
	return thisProcess.runner
}
