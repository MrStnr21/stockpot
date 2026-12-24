// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { and, asc, desc, eq, inArray, lte, max, sql } from 'drizzle-orm'

import type { Db } from '#/server/db/client'
import { digestItems, digests } from '#/server/db/schema/digests'
import { explanations } from '#/server/db/schema/explanations'
import { notes } from '#/server/db/schema/notes'

import type { TodayCard, TodayItem, TodayReason, TodayView } from '../shared/today'
import { expiringBefore, groupOf, orderDigest, type DigestCandidate } from './order'
import { repeatPairs } from './repeats'
import { loadCandidates } from './select'

export interface TodayDependencies {
	readonly db: Db
	readonly researchedNow: () => ReadonlySet<number>
	readonly cardOf: (noteId: number) => Omit<TodayCard, 'reason'> | null
}

interface TodayInput {
	readonly now: Date
	readonly timeZone: string
	readonly digestTime: string
	readonly limit: number
}

export function currentDigest(
	db: Pick<Db, 'select'>,
	{ now, timeZone }: Pick<TodayInput, 'now' | 'timeZone'>,
): typeof digests.$inferSelect | undefined {
	const day = Temporal.Instant.fromEpochMilliseconds(now.getTime())
		.toZonedDateTimeISO(timeZone)
		.toPlainDate()
		.toString()

	return db
		.select()
		.from(digests)
		.where(lte(digests.day, day))
		.orderBy(desc(digests.day))
		.limit(1)
		.get()
}

function itemRows(db: Db, digestId: number, noteId?: number) {
	return db
		.select({
			noteId: notes.id,
			position: digestItems.position,
			action: digestItems.action,
			text: notes.text,
			status: notes.status,
			keptAt: notes.keptAt,
			deletedAt: notes.deletedAt,
			isPrivate: notes.isPrivate,
			expiresAt: notes.expiresAt,
			termId: notes.termId,
			firstShownAt: notes.firstShownAt,
			createdAt: notes.createdAt,
			depth: max(explanations.depth),
			depthAtAction: sql<number | null>`max(case when ${digestItems.actedAt} is null
				or ${explanations.createdAt} <= ${digestItems.actedAt} then ${explanations.depth} end)`.mapWith(
				Number,
			),
		})
		.from(digestItems)
		.innerJoin(notes, eq(digestItems.noteId, notes.id))
		.leftJoin(explanations, eq(explanations.noteId, notes.id))
		.where(
			and(
				eq(digestItems.digestId, digestId),
				noteId === undefined ? undefined : eq(notes.id, noteId),
			),
		)
		.groupBy(digestItems.digestId, digestItems.noteId)
		.orderBy(asc(digestItems.position))
		.all()
}

type ItemRow = ReturnType<typeof itemRows>[number]

function repeatIdsOf(db: Db, rows: readonly ItemRow[]) {
	const ids = rows.flatMap(({ termId, noteId }) => (termId === null ? [] : [noteId]))
	const repeats = new Set<number>()

	if (ids.length > 0) {
		for (const { repeatId, earlierId } of repeatPairs(
			db,
			sql`(select value from json_each(${JSON.stringify(ids)}))`,
		)) {
			repeats.add(repeatId)
			repeats.add(earlierId)
		}
	}

	return repeats
}

interface ItemContext {
	readonly bound: Date
	readonly repeats: ReadonlySet<number>
	readonly researchedNow: ReadonlySet<number>
}

function reasonOf(
	row: ItemRow,
	canGoDeeper: boolean,
	{ bound, repeats, researchedNow }: ItemContext,
): TodayReason | null {
	const candidate: DigestCandidate = { ...row, isRepeat: repeats.has(row.noteId) }

	if (
		groupOf(candidate, bound) === 'repeat' &&
		(row.depth === 1 || row.depth === 2 || row.depth === 3)
	) {
		return { kind: 'repeat', level: canGoDeeper ? row.depth : null }
	}

	if (row.expiresAt !== null && row.expiresAt < bound) {
		return { kind: 'leaves', at: row.expiresAt.toISOString() }
	}

	return researchedNow.has(row.noteId) ? { kind: 'researchNow' } : null
}

function itemOf(
	row: ItemRow,
	{ cardOf }: Pick<TodayDependencies, 'cardOf'>,
	context: ItemContext,
): TodayItem | null {
	const { noteId, position, depthAtAction } = row

	if (row.action === null && (row.deletedAt !== null || row.status === 'archived')) {
		return null
	}

	let { action } = row

	if (action === null) {
		if (row.status === 'read') {
			action = 'understood'
		} else if (row.keptAt !== null) {
			action = 'kept'
		}
	}

	const card = cardOf(noteId)

	if (card === null && action === null) {
		return null
	}

	// Done rows still need a title and a way to Undo a soft delete.
	const compactCard = card ?? {
		noteId,
		title: row.text,
		isPrivate: row.isPrivate,
		category: null,
		flag: null,
		minutes: 1,
		sense: null,
		block: null,
		canGoDeeper: false,
	}

	const source = row.action === null ? 'elsewhere' : 'today'

	/* A completed job adds a level after the action. Use the depth the owner saw
	 * when they acted so a reload still describes the same request. */
	const nextLevel = depthAtAction === 1 ? 2 : null

	const deeperLevel = depthAtAction === 2 ? 3 : nextLevel

	return {
		position,
		card: { ...compactCard, reason: reasonOf(row, compactCard.canGoDeeper, context) },
		action,
		actedBy: action === null ? null : source,
		deeperLevel: action === 'deeper' ? deeperLevel : null,
	}
}

export function remainingCandidates(
	db: Pick<Db, 'select' | 'selectDistinct'>,
	researchedNow: ReadonlySet<number>,
	{ storedIds, bound }: { storedIds: ReadonlySet<number>; bound: Date },
): readonly DigestCandidate[] {
	const candidates = loadCandidates(db, researchedNow).filter(
		({ noteId }) => !storedIds.has(noteId),
	)

	return orderDigest(candidates, { limit: 0, expiringBefore: bound }).carriedOver
}

function tomorrowOf(db: Db, remaining: readonly DigestCandidate[]): TodayView['tomorrow'] {
	const ids = remaining.slice(0, 6).map(({ noteId }) => noteId)

	if (ids.length === 0) {
		return { count: 0, terms: [] }
	}

	const rows = db
		.select({ id: notes.id, text: notes.text })
		.from(notes)
		.where(inArray(notes.id, ids))
		.all()

	const textById = new Map(rows.map(({ id, text }) => [id, text]))

	return {
		count: remaining.length,
		terms: ids.flatMap((id) => textById.get(id) ?? []),
	}
}

export function readToday(deps: TodayDependencies, input: TodayInput): TodayView {
	const { db } = deps
	const { timeZone, digestTime, limit } = input
	const digest = currentDigest(db, input)
	const settings = { timeZone, digestTime, limit }

	if (digest === undefined) {
		return { digest: null, items: [], tomorrow: { count: 0, terms: [] }, ...settings }
	}

	const rows = itemRows(db, digest.id)
	const bound = expiringBefore(digest.day, timeZone)
	const researchedNow = deps.researchedNow()
	const repeats = repeatIdsOf(db, rows)

	const remaining = remainingCandidates(db, researchedNow, {
		storedIds: new Set(rows.map(({ noteId }) => noteId)),
		bound,
	})

	return {
		digest: { id: digest.id, day: digest.day, isOpened: digest.openedAt !== null },
		items: rows.flatMap((row) => itemOf(row, deps, { bound, repeats, researchedNow }) ?? []),
		tomorrow: tomorrowOf(db, remaining),
		...settings,
	}
}

export function readTodayItem(
	deps: TodayDependencies,
	{ digestId, noteId, timeZone }: { digestId: number; noteId: number; timeZone: string },
): TodayItem | null {
	const { db } = deps
	const digest = db.select({ day: digests.day }).from(digests).where(eq(digests.id, digestId)).get()
	const rows = itemRows(db, digestId, noteId)
	const row = rows.at(0)

	if (digest === undefined || row === undefined) {
		return null
	}

	return itemOf(row, deps, {
		bound: expiringBefore(digest.day, timeZone),
		repeats: repeatIdsOf(db, rows),
		researchedNow: deps.researchedNow(),
	})
}
