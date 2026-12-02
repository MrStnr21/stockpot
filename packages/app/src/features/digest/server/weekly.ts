// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import {
	and,
	asc,
	count,
	desc,
	eq,
	gt,
	gte,
	inArray,
	isNotNull,
	isNull,
	lt,
	lte,
	sql,
	type SQL,
} from 'drizzle-orm'
import { alias } from 'drizzle-orm/sqlite-core'

import type { Db } from '#/server/db/client'
import { digests } from '#/server/db/schema/digests'
import { notes } from '#/server/db/schema/notes'

export const summaryWeekday = 7

export interface WeekRange {
	readonly monday: string
	readonly sunday: string
	readonly from: Date
	readonly to: Date
	readonly week: number
}

export function weekOf(day: string, timeZone: string): WeekRange {
	const date = Temporal.PlainDate.from(day).withCalendar('iso8601')
	const week = date.weekOfYear

	if (week === undefined) {
		throw new RangeError('Expected an ISO week number')
	}

	const monday = date.subtract({ days: date.dayOfWeek - 1 })
	const sunday = monday.add({ days: 6 })
	const nextMonday = monday.add({ days: 7 })

	return {
		monday: monday.toString(),
		sunday: sunday.toString(),
		from: new Date(monday.toZonedDateTime({ timeZone }).epochMilliseconds),
		to: new Date(nextMonday.toZonedDateTime({ timeZone }).epochMilliseconds),
		week,
	}
}

interface WeeklyRepeat {
	readonly term: string
	readonly isPrivate: boolean
	readonly times: number
}

export interface WeeklySummary {
	readonly range: WeekRange
	readonly added: number
	readonly read: number
	readonly kept: number
	readonly archived: { readonly unread: number; readonly unseen: number }
	readonly mornings: readonly { readonly day: string; readonly opened: boolean | null }[]
	readonly repeats: readonly WeeklyRepeat[]
}

interface WeeklySummaryInput {
	readonly day: string
	readonly timeZone: string
	readonly today: string
}

const liveNote = isNull(notes.deletedAt)

function inWeek(column: typeof notes.createdAt | typeof notes.keptAt, { from, to }: WeekRange) {
	return and(gte(column, from), lt(column, to))
}

function noteCount(db: Db, ...conditions: (SQL | undefined)[]) {
	return (
		db
			.select({ total: count() })
			.from(notes)
			.where(and(liveNote, ...conditions))
			.get()?.total ?? 0
	)
}

function weekMornings(
	db: Db,
	{ monday, sunday }: WeekRange,
	today: string,
): WeeklySummary['mornings'] {
	const opened = db
		.select({ day: digests.day })
		.from(digests)
		.where(and(gte(digests.day, monday), lte(digests.day, sunday), isNotNull(digests.openedAt)))
		.all()

	const openedDays = new Set(opened.map(({ day }) => day))
	const start = Temporal.PlainDate.from(monday)

	return Array.from({ length: summaryWeekday }, (_, index) => {
		const day = start.add({ days: index }).toString()

		return { day, opened: day > today ? null : openedDays.has(day) }
	})
}

function weekRepeats(db: Db, range: WeekRange): WeeklyRepeat[] {
	const candidates = db
		.selectDistinct({ termId: notes.termId })
		.from(notes)
		.where(and(liveNote, inWeek(notes.createdAt, range), isNotNull(notes.termId)))

	const times = count()
	const newest = sql<number>`max(${notes.createdAt})`

	const ranked = db
		.select({
			termId: notes.termId,
			times: times.as('times'),
			newest: newest.as('newest'),
			isPrivate: sql<number>`max(${notes.isPrivate})`.mapWith(Boolean).as('is_private'),
		})
		.from(notes)
		.where(and(liveNote, inArray(notes.termId, candidates), lt(notes.createdAt, range.to)))
		.groupBy(notes.termId)
		.having(gt(times, 1))
		.orderBy(desc(times), desc(newest), asc(notes.termId))
		.limit(5)
		.as('ranked')

	const latest = alias(notes, 'latest')

	/* Resolve matching timestamps by note id, after limiting the ranked terms. */
	const text = db
		.select({ text: latest.text })
		.from(latest)
		.where(
			and(
				eq(latest.termId, ranked.termId),
				eq(latest.createdAt, ranked.newest),
				isNull(latest.deletedAt),
			),
		)
		.orderBy(desc(latest.id))
		.limit(1)

	return db
		.select({ term: sql<string>`(${text})`, isPrivate: ranked.isPrivate, times: ranked.times })
		.from(ranked)
		.orderBy(desc(ranked.times), desc(ranked.newest), asc(ranked.termId))
		.all()
}

export function weeklySummary(db: Db, { day, timeZone, today }: WeeklySummaryInput): WeeklySummary {
	const range = weekOf(day, timeZone)
	const archivedByTtl = and(eq(notes.status, 'archived'), inWeek(notes.expiresAt, range))

	return {
		range,
		added: noteCount(db, inWeek(notes.createdAt, range)),
		read: noteCount(db, eq(notes.status, 'read'), inWeek(notes.updatedAt, range)),
		kept: noteCount(db, inWeek(notes.keptAt, range)),
		archived: {
			unread: noteCount(db, archivedByTtl, isNotNull(notes.firstShownAt)),
			unseen: noteCount(db, archivedByTtl, isNull(notes.firstShownAt)),
		},
		mornings: weekMornings(db, range, today),
		repeats: weekRepeats(db, range),
	}
}

export interface WeeklyNotice {
	readonly day: string
	readonly added: number
	readonly read: number
	readonly archived: number
	readonly top: WeeklyRepeat | null
}

export function weeklyNotice(summary: WeeklySummary): WeeklyNotice | null {
	const { range, added, read, kept, archived, repeats } = summary
	const archivedTotal = archived.unread + archived.unseen

	if (added === 0 && read === 0 && kept === 0 && archivedTotal === 0) {
		return null
	}

	return { day: range.sunday, added, read, archived: archivedTotal, top: repeats[0] ?? null }
}
