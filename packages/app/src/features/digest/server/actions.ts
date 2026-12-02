// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { and, eq, isNull } from 'drizzle-orm'

import type { Db } from '#/server/db/client'
import { digestItems } from '#/server/db/schema/digests'
import { HttpError } from '#/server/http'
import { log } from '#/server/log'

import type { TodayAction, TodayItem } from '../shared/today'

export interface NoteEffects {
	readonly apply: (noteId: number, action: TodayAction) => Promise<{ deeperLevel: 2 | 3 | null }>
	readonly reverse: (noteId: number, action: TodayAction) => Promise<void>
}

export type ActOutcome =
	{ kind: 'ok'; item: TodayItem } | { kind: 'missing' } | { kind: 'conflict' }

interface ItemKey {
	readonly digestId: number
	readonly noteId: number
}

interface ActionDependencies {
	readonly db: Db
	readonly effects: NoteEffects
	readonly readItem: (digestId: number, noteId: number) => TodayItem | null
}

interface ActInput extends ItemKey {
	readonly action: TodayAction
	readonly now: Date
}

interface UndoInput extends ItemKey {
	/** The action the client believes it undoes; a tab loaded before the client sent it names none. */
	readonly expected?: TodayAction
}

const inFlight = new WeakMap<Db, Map<number, Promise<null>>>()

/* The claim is durable, but a note effect can await the job runner. Let another request on this
 * note see the settled claim, so it cannot Undo an effect that is still running. */
async function withNote<T>(db: Db, noteId: number, run: () => Promise<T>): Promise<T> {
	let busy = inFlight.get(db)

	if (busy === undefined) {
		busy = new Map()
		inFlight.set(db, busy)
	}

	const previous = busy.get(noteId)
	const { promise, resolve } = Promise.withResolvers<null>()

	busy.set(noteId, promise)

	try {
		await previous

		return await run()
	} finally {
		resolve(null)

		if (busy.get(noteId) === promise) {
			busy.delete(noteId)
		}
	}
}

function itemKey({ digestId, noteId }: ItemKey) {
	return and(eq(digestItems.digestId, digestId), eq(digestItems.noteId, noteId))
}

function readClaim(db: Db, key: ItemKey) {
	return db
		.select({ action: digestItems.action, actedAt: digestItems.actedAt })
		.from(digestItems)
		.where(itemKey(key))
		.get()
}

function answer({ readItem }: ActionDependencies, { digestId, noteId }: ItemKey): ActOutcome {
	const item = readItem(digestId, noteId)

	return item === null ? { kind: 'missing' } : { kind: 'ok', item }
}

function effectFailed(error: HttpError): ActOutcome {
	if (error.status === 404) {
		return { kind: 'missing' }
	}

	if (error.status === 409) {
		return { kind: 'conflict' }
	}

	throw error
}

function release(key: ItemKey, action: TodayAction, revert: () => void) {
	try {
		revert()
	} catch {
		const { digestId, noteId } = key

		log.warn('Could not release a digest action', { digestId, noteId, action })
	}
}

export async function actOnItem(deps: ActionDependencies, input: ActInput): Promise<ActOutcome> {
	const { db, effects } = deps
	const { noteId, action, now } = input
	const key = itemKey(input)

	return withNote(db, noteId, async () => {
		const claim = db
			.update(digestItems)
			.set({ action, actedAt: now })
			.where(and(key, isNull(digestItems.action)))
			.returning({ noteId: digestItems.noteId })
			.get()

		if (claim === undefined) {
			const current = readClaim(db, input)

			if (current === undefined) {
				return { kind: 'missing' }
			}

			return current.action === action ? answer(deps, input) : { kind: 'conflict' }
		}

		let result: Awaited<ReturnType<NoteEffects['apply']>>

		try {
			result = await effects.apply(noteId, action)
		} catch (error) {
			release(input, action, () => {
				db.update(digestItems)
					.set({ action: null, actedAt: null })
					.where(and(key, eq(digestItems.action, action), eq(digestItems.actedAt, now)))
					.run()
			})

			if (error instanceof HttpError) {
				return effectFailed(error)
			}

			throw error
		}

		const outcome = answer(deps, input)

		return outcome.kind === 'ok' ? { kind: 'ok', item: { ...outcome.item, ...result } } : outcome
	})
}

export async function undoItem(deps: ActionDependencies, input: UndoInput): Promise<ActOutcome> {
	const { db, effects } = deps
	const { noteId } = input
	const key = itemKey(input)

	return withNote(db, noteId, async () => {
		const original = readClaim(db, input)

		if (original === undefined) {
			return { kind: 'missing' }
		}

		const { action, actedAt } = original

		if (action === null) {
			return answer(deps, input)
		}

		if (input.expected !== undefined && action !== input.expected) {
			return { kind: 'conflict' }
		}

		const oldTime =
			actedAt === null ? isNull(digestItems.actedAt) : eq(digestItems.actedAt, actedAt)

		const claim = db
			.update(digestItems)
			.set({ action: null, actedAt: null })
			.where(and(key, eq(digestItems.action, action), oldTime))
			.returning({ noteId: digestItems.noteId })
			.get()

		if (claim === undefined) {
			const current = readClaim(db, input)

			if (current === undefined) {
				return { kind: 'missing' }
			}

			return current.action === null ? answer(deps, input) : { kind: 'conflict' }
		}

		if (action !== 'deeper') {
			try {
				await effects.reverse(noteId, action)
			} catch (error) {
				if (error instanceof HttpError && error.status === 404) {
					return { kind: 'missing' }
				}

				release(input, action, () => {
					db.update(digestItems)
						.set({ action, actedAt })
						.where(and(key, isNull(digestItems.action)))
						.run()
				})

				if (error instanceof HttpError) {
					return effectFailed(error)
				}

				throw error
			}
		}

		return answer(deps, input)
	})
}
