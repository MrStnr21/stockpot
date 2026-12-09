// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { and, desc, eq, gte, isNull, lte, type SQLWrapper } from 'drizzle-orm'

import { normalizeTerm } from '#/lib/normalize'
import type { Db } from '#/server/db/client'
import { notes } from '#/server/db/schema/notes'

const replayWindowMs = 120_000

interface Capture {
	readonly text: string
	readonly context: string | null
	readonly url: string | null
	readonly private: boolean
}

type Replay = Pick<typeof notes.$inferSelect, 'id' | 'status'>

interface ReplayQuery extends SQLWrapper {
	readonly get: () => Replay | undefined
}

/** Normalized terms already have a merge target. Other captures use a short indexed replay window. */
export function findShortcutReplay(
	db: Pick<Db, 'select'>,
	capture: Capture,
	now = Date.now(),
): Replay | null {
	if (normalizeTerm(capture.text) !== null) {
		return null
	}

	return selectShortcutReplay(db, capture, now).get() ?? null
}

export function selectShortcutReplay(
	db: Pick<Db, 'select'>,
	capture: Capture,
	now: number,
): ReplayQuery {
	const earliest = new Date(now - replayWindowMs)
	const latest = new Date(now)

	return db
		.select({ id: notes.id, status: notes.status })
		.from(notes)
		.where(
			and(
				gte(notes.createdAt, earliest),
				lte(notes.createdAt, latest),
				eq(notes.source, 'shortcut'),
				eq(notes.text, capture.text),
				capture.context === null ? isNull(notes.context) : eq(notes.context, capture.context),
				capture.url === null ? isNull(notes.url) : eq(notes.url, capture.url),
				eq(notes.isPrivate, capture.private),
				isNull(notes.deletedAt),
			),
		)
		.orderBy(desc(notes.createdAt), desc(notes.id))
		.limit(1)
}
