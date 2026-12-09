// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import type { McpPorts } from '#/features/integrations/mcp/server'
import { changeNote, encodeCursor, getAgentNote, listAgentNotes } from '#/features/notes/server'
import {
	nextAgentCard,
	readAgentCards,
	saveAgentCard,
} from '#/features/research/server/agent-cards'
import { readSettings, readTimeZone } from '#/features/settings/server'
import { instanceDeeper, instanceResearchNow } from '#/instance'
import type { Db } from '#/server/db/client'
import { instanceDb } from '#/server/db/instance'
import { HttpError } from '#/server/http'
import { openLink } from '#/server/links/open-link'

type MarkChange = Parameters<McpPorts['markNote']>[1]

type MarkResult = ReturnType<McpPorts['markNote']>

function markNote(db: Db, id: number, change: MarkChange): MarkResult {
	// The comparison and changeNote's nested transaction use the same SQLite write lock.
	return db.transaction(
		(): MarkResult => {
			const note = getAgentNote(db, id)

			if (note === undefined) {
				return { error: 'not_found' }
			}

			const unchanged =
				'status' in change ? note.status === change.status : note.kept === change.kept

			if (unchanged) {
				return { outcome: 'unchanged', status: note.status, kept: note.kept }
			}

			try {
				const { status } = changeNote(db, id, change)
				const kept = 'kept' in change ? change.kept : note.kept

				return { outcome: 'changed', status, kept }
			} catch (error) {
				if (error instanceof HttpError && error.status === 404) {
					return { error: 'not_found' }
				}

				if (error instanceof HttpError && error.status === 409 && 'status' in change) {
					return { error: 'status_conflict', from: note.status, to: change.status }
				}

				throw error
			}
		},
		{ behavior: 'immediate' },
	)
}

async function queueResearch<T>(request: Promise<T>): Promise<T | { error: 'jobs_unavailable' }> {
	try {
		return await request
	} catch (error) {
		if (error instanceof HttpError && error.details.code === 'jobs_unavailable') {
			return { error: 'jobs_unavailable' }
		}

		throw error
	}
}

export async function instanceMcpPorts(signal: AbortSignal): Promise<McpPorts> {
	const db = await instanceDb()

	return {
		listNotes: (query) => listAgentNotes(db, query),
		noteCursor: ({ createdAt, id }) => encodeCursor({ createdAt: new Date(createdAt), id }),
		getNote: (id) => getAgentNote(db, id),
		readCards: (id) => readAgentCards(db, id),
		nextCard: (id) => nextAgentCard(db, id),
		saveCard: async (input) =>
			saveAgentCard(
				{
					db,
					language: readSettings(db).cardLanguage,
					openLink: async (url, linkSignal) => openLink(url, { signal: linkSignal }),
					signal,
				},
				input,
			),
		markNote: (id, change) => markNote(db, id, change),
		researchFirst: async (ids) => queueResearch(instanceResearchNow(ids)),
		researchNext: async (id, options) => queueResearch(instanceDeeper(id, options)),
		timeZone: () => readTimeZone(db),
		now: () => new Date(),
	}
}
