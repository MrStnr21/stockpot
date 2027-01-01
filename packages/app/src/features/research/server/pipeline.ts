// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

/*
 * The research job: assemble the note's task, call the router, save the card and learn from it. The
 * other features it needs (notes, settings) and the runner come in as dependencies, because features
 * never import each other: src/instance.ts composes them.
 */
import { and, eq, inArray, isNull } from 'drizzle-orm'

import type { Db } from '#/server/db/client'
import { notes, type NoteStatus } from '#/server/db/schema/notes'
import { EngineError } from '#/server/engines/contract'
import { NoEngineError } from '#/server/engines/no-engine'
import type { Router } from '#/server/engines/router'
import type { Priority } from '#/server/jobs/queue'
import type { JobContext, JobDefinition } from '#/server/jobs/types'
import type { LinkOutcome } from '#/server/links/open-link'
import { log } from '#/server/log'

import { assemble } from './assemble'
import {
	callRouter,
	notifyReady,
	publicEngineError,
	runAtAfterReset,
	type ReadyNote,
} from './engine-call'
import { progressReporter, type ProgressBoard } from './ideas'
import { checkSources } from './links'
import { save } from './save'
import { withoutSourceNumbers } from './source-numbers'

export interface ResearchPayload {
	noteId: number
	/* Set by research now: the job keeps its priority across a wait for an engine's reset and notifies
	 * when its card is saved. Rows queued before it existed have none and run as background work. */
	now?: true
}

/** The priority a payload's job runs at: research now overtakes the nightly batch. */
export function priorityOf(payload: ResearchPayload): Priority {
	return payload.now === true ? 'now' : 'batch'
}

export type { ReadyNote } from './engine-call'

/** What a first-level card tells about its term. */
export interface LearnedCard {
	readonly sense: string
	readonly aliases: readonly string[]
}

export interface ResearchDependencies {
	readonly db: Db
	readonly router: Pick<Router, 'explain' | 'research'>
	readonly openLink: (url: string, signal: AbortSignal) => Promise<LinkOutcome>
	/** The card language from settings, read when a run starts. */
	readonly language: () => string
	/** Queues the same job again at `runAt`: a draft's redo, or a run after an engine's reset. */
	readonly later: (payload: ResearchPayload, runAt: Date) => void
	/** Records a card's sense and aliases on its term. */
	readonly learn: (termId: number, card: LearnedCard) => void
	/**
	 * Called once when a research-now job has saved the note's first card. The job does not wait for
	 * it, and logs and drops a throw or a rejection.
	 */
	readonly notify: (ready: ReadyNote) => void | Promise<void>
	readonly now?: () => Date
	/** Where an idea's research progress is shown while its job runs; without it none is kept. */
	readonly progress?: ProgressBoard
}

const maxAttempts = 3

// Statuses a failed run may change: ready and read keep a draft's redo visible, archived is the owner's.
const unfinished: NoteStatus[] = ['new', 'queued', 'researching', 'failed']

function setUnfinishedStatus(db: Db, noteId: number, status: NoteStatus): boolean {
	return (
		db
			.update(notes)
			.set({ status })
			.where(and(eq(notes.id, noteId), inArray(notes.status, unfinished)))
			.run().changes > 0
	)
}

function learnFrom(
	deps: ResearchDependencies,
	{ noteId, termId, card }: { noteId: number; termId: number; card: LearnedCard },
) {
	try {
		deps.learn(termId, { sense: card.sense, aliases: card.aliases })
	} catch (error) {
		// The card is saved and a term that learned nothing still works. Only names, never card text.
		log.warn('Learning from a card failed', {
			noteId,
			termId,
			name: error instanceof Error ? error.name : 'unknown',
		})
	}
}

function queueAfterReset(deps: ResearchDependencies, payload: ResearchPayload, reset: Date) {
	deps.later(payload, runAtAfterReset(reset, deps.now?.() ?? new Date()))
}

/*
 * Settles the engine failures a retry cannot help with, and returns whether it did. A limit with no
 * engine left waits for its reset in a new job, so it spends no attempt. A rejected key fails the
 * note when writing its first card. When no note status changes, the runner records the failed job.
 */
function settleEngineFailure(
	deps: ResearchDependencies,
	payload: ResearchPayload,
	error: EngineError,
): boolean {
	const { db } = deps
	const { failure } = error

	if (failure.kind === 'rate_limited') {
		setUnfinishedStatus(db, payload.noteId, 'queued')
		queueAfterReset(deps, payload, failure.resetsAt)

		return true
	}

	if (failure.kind === 'auth') {
		if (!setUnfinishedStatus(db, payload.noteId, 'failed')) {
			return false
		}

		log.warn('Research failed: the engine rejected its key', {
			noteId: payload.noteId,
			kind: failure.kind,
		})

		return true
	}

	return false
}

/* The board is cleared when the job ends, so the pages are read now. Only set when known, so a
 * note without progress is notified with its id alone. */
function readyNote(board: ProgressBoard | undefined, noteId: number): ReadyNote {
	const pagesRead = board?.get(noteId)?.pages

	return pagesRead === undefined ? { noteId } : { noteId, pagesRead }
}

async function research(
	deps: ResearchDependencies,
	payload: ResearchPayload,
	context: JobContext,
): Promise<void> {
	const { db, language } = deps
	const { noteId } = payload

	try {
		const task = assemble(db, { noteId, language })

		if (task === null) {
			return
		}

		/* Only the research task reports steps; the callback is silent once this attempt is aborted. */
		const onProgress =
			task.input.task === 'research'
				? progressReporter(deps.progress, noteId, context.signal)
				: undefined

		const result = await callRouter(deps.router, { ...task, onProgress }, context)

		const answer =
			task.input.task === 'research' ? withoutSourceNumbers(result.output) : result.output

		const card = await checkSources(answer, {
			format: task.input.output.id,
			open: deps.openLink,
			signal: context.signal,
		})

		context.signal.throwIfAborted()

		const kept = card.sources.length
		const dropped = result.output.sources.length - kept

		if (dropped > 0) {
			log.info('Checked card links', { noteId, kept, dropped })
		}

		const saved = save(db, task, { ...result, output: card })

		if (saved === null) {
			return
		}

		if (result.draft) {
			// Background work: without the flag, so the finished card does not notify a second time.
			queueAfterReset(deps, { noteId }, result.redoAt)
		}

		// Depth is always 1 here, so every card names its sense and aliases.
		if (saved.termId !== null) {
			learnFrom(deps, { noteId, termId: saved.termId, card })
		}

		// Last, so nothing after it can throw and make a retry notify again.
		if (payload.now === true) {
			notifyReady(deps.notify, readyNote(deps.progress, noteId))
		}
	} catch (error) {
		if (!(error instanceof EngineError && settleEngineFailure(deps, payload, error))) {
			throw error
		}
	} finally {
		// Whatever way the run ended, the note is no longer being researched by it.
		deps.progress?.clear(noteId)
	}
}

/** The `research` job: writes a note's first card. Its payload names the note, whatever its status. */
export function createResearchJob(deps: ResearchDependencies): JobDefinition<ResearchPayload> {
	return {
		kind: 'research',
		maxAttempts,
		// Just above the engine's own 15-minute research timeout, so that one fires first.
		timeout: 16 * 60_000,
		run: async (payload, context) => {
			try {
				await research(deps, payload, context)
			} catch (error) {
				const failed = error instanceof NoEngineError || context.attempt >= maxAttempts

				setUnfinishedStatus(deps.db, payload.noteId, failed ? 'failed' : 'queued')

				if (error instanceof EngineError) {
					throw publicEngineError(error)
				}

				throw error
			}
		},
		// The process stopped before the last attempt could settle the note, which still says researching.
		outOfAttempts: ({ noteId }) => {
			setUnfinishedStatus(deps.db, noteId, 'failed')
		},
	}
}

export interface QueueDependencies {
	readonly db: Db
	readonly enqueue: (payload: ResearchPayload, priority: Priority) => void
}

/*
 * Queues a research job per note, then marks the notes that wait for one. The jobs come first and
 * the handler accepts any status, so a crash between the two leaves no note queued without a job.
 */
export function queueResearch(
	{ db, enqueue }: QueueDependencies,
	noteIds: readonly number[],
	priority: Priority,
): void {
	for (const noteId of noteIds) {
		enqueue(priority === 'now' ? { noteId, now: true } : { noteId }, priority)
	}

	if (noteIds.length === 0) {
		return
	}

	db.update(notes)
		.set({ status: 'queued' })
		.where(
			and(
				inArray(notes.id, [...noteIds]),
				isNull(notes.deletedAt),
				inArray(notes.status, ['new', 'failed']),
			),
		)
		.run()
}
