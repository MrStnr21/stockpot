// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { and, eq, isNull } from 'drizzle-orm'
import * as v from 'valibot'

import type { Db } from '#/server/db/client'
import type { CardSource } from '#/server/db/schema/explanations'
import { notes } from '#/server/db/schema/notes'
import type { Depth, JsonValue } from '#/server/engines/contract'

import { depths } from '../shared/formats'
import { newestPerDepth, selectNoteCards, sourcesOf } from './card-view'

type CardBody = Readonly<Record<string, JsonValue>>

export interface AgentCard {
	readonly depth: Depth
	readonly format: string
	readonly body: CardBody
	readonly sources: CardSource[]
	readonly uncertain: boolean
	readonly draft: boolean
	readonly writtenBy: 'engine' | 'mcp'
	readonly createdAt: string
}

// SQLite has already parsed the JSON column; only its top-level object shape remains to check.
const storedBody = v.record(
	v.string(),
	v.custom<JsonValue>((value) => value !== undefined),
)

/** The newest card per depth, by creation time and then id, on a live non-private note. */
export function readAgentCards(db: Db, noteId: number): AgentCard[] {
	return db.transaction((tx) => {
		const visible = tx
			.select({ id: notes.id })
			.from(notes)
			.where(and(eq(notes.id, noteId), isNull(notes.deletedAt), eq(notes.isPrivate, false)))
			.get()

		if (visible === undefined) {
			return []
		}

		const rows = newestPerDepth(selectNoteCards(tx, noteId).all())
		const cards: AgentCard[] = []

		for (const depth of depths) {
			const row = rows.get(depth)
			const parsed = v.safeParse(storedBody, row?.body)

			if (row !== undefined && parsed.success) {
				cards.push({
					depth,
					format: row.format,
					body: parsed.output,
					sources: sourcesOf(row),
					uncertain: row.isUncertain,
					draft: row.isDraft,
					writtenBy: row.engine === 'mcp' ? 'mcp' : 'engine',
					createdAt: row.createdAt.toISOString(),
				})
			}
		}

		return cards
	})
}
