// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { and, eq, isNull } from 'drizzle-orm'

import type { Db } from '#/server/db/client'
import { explanations, type CardSource } from '#/server/db/schema/explanations'
import { notes } from '#/server/db/schema/notes'
import type { CardInput } from '#/server/engines/contract'
import { promptVersion as enginePromptVersion } from '#/server/engines/prompt'
import type { CardResult } from '#/server/engines/router'

import { resetDeletedNote, type Transaction } from './assemble'

interface FirstCardTask {
	readonly noteId: number
	readonly categoryId: number
	readonly promptVersion?: string
	readonly markReady?: boolean
	readonly input: {
		readonly output: Pick<CardInput['output'], 'id'>
		readonly language: string
	}
}

export type CardToSave = CardResult<{
	readonly sources: CardSource[]
	readonly uncertain: boolean
}>

export function save(
	db: Db | Transaction,
	{
		noteId,
		categoryId,
		input,
		promptVersion = enginePromptVersion,
		markReady = false,
	}: FirstCardTask,
	result: CardToSave,
): { termId: number | null } | null {
	return db.transaction(
		(tx) => {
			const byId = eq(notes.id, noteId)

			const note = tx
				.select({ termId: notes.termId, categoryId: notes.categoryId, status: notes.status })
				.from(notes)
				.where(and(byId, isNull(notes.deletedAt)))
				.get()

			if (note === undefined) {
				resetDeletedNote(tx, noteId)

				return null
			}

			const firstCards = and(eq(explanations.noteId, noteId), eq(explanations.depth, 1))

			const finished = tx
				.select({ id: explanations.id })
				.from(explanations)
				.where(and(firstCards, eq(explanations.isDraft, false)))
				.get()

			// Separate jobs for the same note may finish in either order. Keep the first completed card.
			if (finished !== undefined) {
				return null
			}

			const { sources, uncertain, ...body } = result.output
			tx.delete(explanations)
				.where(and(firstCards, eq(explanations.isDraft, true)))
				.run()
			tx.insert(explanations)
				.values({
					noteId,
					termId: note.termId,
					format: input.output.id,
					depth: 1,
					language: input.language,
					body,
					sources,
					isUncertain: uncertain,
					isDraft: result.draft,
					engine: result.engine,
					model: result.model,
					promptVersion,
					searchSuggestions: result.searchSuggestions,
				})
				.run()
			tx.update(notes)
				.set({
					status:
						markReady || note.status === 'queued' || note.status === 'researching'
							? 'ready'
							: note.status,
					categoryId: note.categoryId ?? categoryId,
				})
				.where(byId)
				.run()

			return { termId: note.termId }
		},
		{ behavior: 'immediate' },
	)
}
