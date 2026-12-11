// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

/*
 * The jobs behind an opened card: the research job writes level 1 and moves the note's status, a
 * deeper job writes the level its payload names. The worker takes running jobs first, then due queued
 * ones by priority, run time and id (server/jobs/queue.ts), so that order also counts the jobs ahead.
 */
import { and, asc, eq, gte, isNull, or } from 'drizzle-orm'
import * as v from 'valibot'

import {
	failureKinds,
	type FailureCause,
	type FailureKind,
	type FailureView,
	type JobView,
} from '#/features/research/shared/card-view'
import { engineRuns, jobs } from '#/server/db/schema/jobs'
import { isNoEngineMessage } from '#/server/engines/no-engine'
import {
	jobsOfKinds,
	newestJobForNote,
	priorities,
	type JobSummary,
	type Queryable,
} from '#/server/jobs/queue'

const noteId = v.pipe(v.number(), v.integer())

const researchPayload = v.object({ noteId })

const deeperPayload = v.object({ noteId, depth: v.picklist([2, 3]) })

/** A job and the card level it writes, 1 to 3. */
interface LevelJob {
	readonly job: JobSummary
	readonly noteId: number
	readonly depth: 1 | 2 | 3
}

function levelJob(job: JobSummary): LevelJob | null {
	if (job.kind === 'research') {
		const parsed = v.safeParse(researchPayload, job.payload)

		return parsed.success ? { job, noteId: parsed.output.noteId, depth: 1 } : null
	}

	const parsed = v.safeParse(deeperPayload, job.payload)

	return parsed.success ? { job, ...parsed.output } : null
}

/** Whether the worker takes queued job `a` before queued job `b`. */
function takenBefore(a: JobSummary, b: JobSummary): boolean {
	if (a.priority !== b.priority) {
		return a.priority > b.priority
	}

	if (a.runAt.getTime() !== b.runAt.getTime()) {
		return a.runAt < b.runAt
	}

	return a.id < b.id
}

/** Running first, then the worker's order. */
function comesFirst(a: JobSummary, b: JobSummary): boolean {
	if ((a.status === 'running') !== (b.status === 'running')) {
		return a.status === 'running'
	}

	return takenBefore(a, b)
}

function jobView(job: JobSummary, active: readonly JobSummary[], now: Date): JobView {
	const running = job.status === 'running'

	const ahead = running
		? 0
		: active.filter(
				(other) =>
					other.id !== job.id &&
					(other.status === 'running' || (other.runAt <= now && takenBefore(other, job))),
			).length

	return {
		state: running ? 'researching' : 'queued',
		priority: job.priority >= priorities.now ? 'now' : 'batch',
		runAt: job.runAt.toISOString(),
		queuedAt: job.createdAt.toISOString(),
		ahead,
	}
}

export interface CardFailure {
	readonly kind: FailureKind
	readonly cause: FailureCause | null
	readonly attempts: number
	readonly at: string
	readonly engine: string | null
}

/** The kind in "The engine failed: <kind>" (research/server/engine-call.ts); anything else is `error`. */
export function failureKind(lastError: string | null): FailureKind {
	const kind = /^The engine failed: (?<kind>\w+)$/u.exec(lastError ?? '')?.groups?.kind

	return failureKinds.find((known) => known === kind) ?? 'error'
}

/** A preceding attempt may have fallen back to a rejecting engine before failing on a timeout. */
function rejectedEngine(db: Queryable, jobId: number): string | null {
	const fromLastAttempt = or(isNull(jobs.startedAt), gte(engineRuns.startedAt, jobs.startedAt))

	const run = db
		.select({ engine: engineRuns.engine })
		.from(engineRuns)
		.innerJoin(jobs, eq(jobs.id, engineRuns.jobId))
		.where(and(eq(engineRuns.jobId, jobId), eq(engineRuns.outcome, 'auth'), fromLastAttempt))
		.orderBy(asc(engineRuns.id))
		.limit(1)
		.get()

	return run?.engine ?? null
}

function failureTime(job: JobSummary): Date {
	return job.finishedAt ?? job.createdAt
}

function failureOf(db: Queryable, job: JobSummary): CardFailure {
	const kind = failureKind(job.lastError)

	const failure: CardFailure = {
		kind,
		cause: isNoEngineMessage(job.lastError) ? 'no_engine' : null,
		attempts: job.attempts,
		at: failureTime(job).toISOString(),
		engine: kind === 'auth' ? rejectedEngine(db, job.id) : null,
	}

	return failure satisfies FailureView
}

/**
 * The failure of the note's newest research job, or `null` when that job did not fail or there is
 * none. A rejected key ends a first card's job as done (pipeline.ts), so an older failed job is
 * never shown for it: the card then gives the generic reason.
 */
function lastFailure(db: Queryable, id: number): CardFailure | null {
	const newest = newestJobForNote(db, 'research', id)

	return newest?.status === 'failed' ? failureOf(db, newest) : null
}

function failedLater(a: JobSummary, b: JobSummary): boolean {
	const aTime = failureTime(a).getTime()
	const bTime = failureTime(b).getTime()

	return aTime === bTime ? a.id > b.id : aTime > bTime
}

/**
 * One `now` and one batch job can wait for a level at once (deeper.ts), so the failure shown is
 * the one that finished last. A newer queued, running or done job hides it.
 */
// oxlint-disable-next-line eslint/max-params -- The same failed rows are reused for all depths.
function levelFailure(
	db: Queryable,
	failed: readonly LevelJob[],
	id: number,
	depth: 1 | 2 | 3,
): CardFailure | null {
	let newest: JobSummary | null = null

	for (const candidate of failed) {
		if (
			candidate.noteId === id &&
			candidate.depth === depth &&
			(newest === null || failedLater(candidate.job, newest))
		) {
			newest = candidate.job
		}
	}

	if (newest === null) {
		return null
	}

	const latestJob =
		depth === 1 ? newestJobForNote(db, 'research', id) : newestJobForNote(db, 'deeper', id, depth)

	return latestJob?.status === 'failed' ? failureOf(db, newest) : null
}

export interface NoteJobs {
	/** The job each level waits on, level 1 first: the one the worker takes first. */
	readonly levels: readonly [JobView | null, JobView | null, JobView | null]
	/** Per level, the latest failure unless a newer job supersedes it or one runs or waits for now. */
	readonly levelFailures: readonly [CardFailure | null, CardFailure | null, CardFailure | null]
	readonly failure: CardFailure | null
}

/** The note's active jobs and failures per level. */
export function noteJobs(
	db: Queryable,
	{ id, failed }: { id: number; failed: boolean },
	now: Date,
): NoteJobs {
	const active = jobsOfKinds(db, ['research', 'deeper'], ['queued', 'running'])

	const failedLevels = jobsOfKinds(db, ['research', 'deeper'], ['failed'])
		.map((job) => levelJob(job))
		.filter((job) => job !== null)

	const first: [JobSummary | null, JobSummary | null, JobSummary | null] = [null, null, null]

	for (const job of active) {
		const found = levelJob(job)
		const current = found === null ? null : first[found.depth - 1]

		if (found?.noteId === id && (current === null || comesFirst(job, current))) {
			first[found.depth - 1] = job
		}
	}

	function view(job: JobSummary | null) {
		return job === null ? null : jobView(job, active, now)
	}

	const levels: NoteJobs['levels'] = [view(first[0]), view(first[1]), view(first[2])]

	function failureAt(depth: 1 | 2 | 3): CardFailure | null {
		const job = levels[depth - 1]

		if (job?.state === 'researching' || job?.priority === 'now') {
			return null
		}

		return levelFailure(db, failedLevels, id, depth)
	}

	return {
		levels,
		levelFailures: [failureAt(1), failureAt(2), failureAt(3)],
		failure: failed ? lastFailure(db, id) : null,
	}
}
