// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import type { Database } from 'bun:sqlite'
import { afterEach, beforeEach, describe, expect, it, setSystemTime } from 'bun:test'
import { digestRowFactory } from '#tests/factories/digests'
import { noteRowFactory } from '#tests/factories/notes'
import { termRowFactory } from '#tests/factories/terms'
import { createTestDb, type TestDb } from '#tests/setup/db'
import { eq } from 'drizzle-orm'

import { notes } from '#/server/db/schema/notes'

import { weeklyNotice, weeklySummary } from './weekly'

const day = '2026-11-22'

const now = new Date('2026-11-22T08:30:00Z')

const lastWeek = new Date('2026-11-15T23:59:59.999Z')

const thisWeek = new Date('2026-11-18T12:00:00Z')

const nextWeek = new Date('2026-11-23T00:00:00Z')

describe('weeklySummary', () => {
	let sqlite: Database
	let db: TestDb

	beforeEach(async () => {
		setSystemTime(now)
		;({ sqlite, db } = await createTestDb())
	})

	afterEach(() => {
		sqlite.close()
		setSystemTime()
	})

	async function addNote(createdAt: Date, values: Partial<typeof notes.$inferInsert> = {}) {
		return noteRowFactory.transient({ db }).create({ createdAt, updatedAt: createdAt, ...values })
	}

	function summary(today = day) {
		return weeklySummary(db, { day, timeZone: 'UTC', today })
	}

	it('counts added notes inside the half-open week, including private notes without cards or terms', async () => {
		await addNote(lastWeek)
		await addNote(new Date('2026-11-16T00:00:00Z'), { isPrivate: true })
		await addNote(new Date('2026-11-22T23:59:59.999Z'))
		await addNote(nextWeek)

		expect(summary().added).toBe(2)
	})

	it('counts read notes by status and updated time, and kept notes by kept time', async () => {
		await addNote(lastWeek, { status: 'read', updatedAt: thisWeek, keptAt: thisWeek })
		await addNote(lastWeek, { status: 'read', keptAt: lastWeek })
		await addNote(thisWeek, { status: 'ready', keptAt: nextWeek })

		expect(summary()).toMatchObject({ added: 1, read: 1, kept: 1 })
	})

	it('ignores deleted notes and counts them again after restoration', async () => {
		const { id: termId } = await termRowFactory.transient({ db }).create()
		await addNote(lastWeek, { termId })

		const read = await addNote(thisWeek, {
			termId,
			status: 'read',
			keptAt: thisWeek,
			deletedAt: now,
		})

		const archived = await addNote(thisWeek, { status: 'archived', expiresAt: now, deletedAt: now })

		expect(summary()).toMatchObject({
			added: 0,
			read: 0,
			kept: 0,
			archived: { unread: 0, unseen: 0 },
			repeats: [],
		})

		db.update(notes).set({ deletedAt: null }).where(eq(notes.id, read.id)).run()
		db.update(notes).set({ deletedAt: null }).where(eq(notes.id, archived.id)).run()

		expect(summary()).toMatchObject({
			added: 2,
			read: 1,
			kept: 1,
			archived: { unread: 0, unseen: 1 },
			repeats: [{ term: read.text, isPrivate: false, times: 2 }],
		})
	})

	it('splits TTL archives by whether they were shown and excludes manual or restored archives', async () => {
		const expiresAt = new Date('2026-11-22T00:00:00Z')
		await addNote(lastWeek, { status: 'archived', expiresAt, firstShownAt: thisWeek })
		await addNote(lastWeek, { status: 'archived', expiresAt })
		await addNote(lastWeek, { status: 'archived', expiresAt: lastWeek })
		await addNote(lastWeek, { status: 'archived', expiresAt: nextWeek })
		await addNote(lastWeek, { status: 'archived', expiresAt: null })
		await addNote(lastWeek, { status: 'ready', expiresAt })

		expect(summary().archived).toEqual({ unread: 1, unseen: 1 })
	})

	it('shows seven stored digest days and marks future mornings as pending', async () => {
		const digest = digestRowFactory.transient({ db })

		await Promise.all(
			['16', '17', '18', '19'].map(async (date) =>
				digest.create({
					day: `2026-11-${date}`,
					createdAt: new Date(`2026-11-${date}T08:30:00Z`),
					openedAt: date === '18' ? null : new Date(`2026-11-${date}T09:00:00Z`),
				}),
			),
		)

		expect(summary().mornings).toEqual([
			{ day: '2026-11-16', opened: true },
			{ day: '2026-11-17', opened: true },
			{ day: '2026-11-18', opened: false },
			{ day: '2026-11-19', opened: true },
			{ day: '2026-11-20', opened: false },
			{ day: '2026-11-21', opened: false },
			{ day: '2026-11-22', opened: false },
		])
		expect(summary('2026-11-19').mornings.map(({ opened }) => opened)).toEqual([
			true,
			true,
			false,
			true,
			null,
			null,
			null,
		])
	})

	it("counts all eligible history for terms active this week and uses the newest eligible note's text", async () => {
		const term = termRowFactory.transient({ db })
		const earlier = await term.create({ term: 'earlier' })
		const frequent = await term.create({ term: 'frequent' })
		const single = await term.create({ term: 'single' })
		const inactive = await term.create({ term: 'inactive' })

		await addNote(new Date('2026-11-02T12:00:00Z'), { termId: earlier.id, isPrivate: true })

		const latestPublic = await addNote(thisWeek, { termId: earlier.id })
		await addNote(nextWeek, { termId: earlier.id })

		await addNote(thisWeek, { termId: frequent.id })
		await addNote(thisWeek, { termId: frequent.id })

		const latestPrivate = await addNote(new Date('2026-11-19T12:00:00Z'), {
			termId: frequent.id,
			isPrivate: true,
		})

		await addNote(thisWeek, { termId: frequent.id, deletedAt: now })

		await addNote(thisWeek, { termId: single.id })
		await addNote(lastWeek, { termId: inactive.id })
		await addNote(lastWeek, { termId: inactive.id })
		await addNote(thisWeek)
		await addNote(thisWeek)

		expect(summary().repeats).toEqual([
			{ term: latestPrivate.text, isPrivate: true, times: 3 },
			{ term: latestPublic.text, isPrivate: true, times: 2 },
		])
	})

	it('limits repeats to five, breaking ties by latest capture time and then term id', async () => {
		const termFactory = termRowFactory.transient({ db })
		const newer = new Date('2026-11-19T12:00:00Z')

		const captures = [
			['first older', thisWeek],
			['first newer', newer],
			['second newer', newer],
			['second older', thisWeek],
			['third older', thisWeek],
			['fourth older', thisWeek],
		] as const

		await Promise.all(
			captures.map(async ([text, createdAt], index) => {
				const { id: termId } = await termFactory.create({ id: index + 1, term: text })
				await addNote(createdAt, { termId })
				await addNote(createdAt, { termId, text })
			}),
		)

		expect(summary().repeats).toEqual(
			['first newer', 'second newer', 'first older', 'second older', 'third older'].map((term) => ({
				term,
				times: 2,
				isPrivate: false,
			})),
		)
	})

	it('returns zeros, seven unopened mornings and no repeats for an empty week', () => {
		expect(summary()).toMatchObject({
			added: 0,
			read: 0,
			kept: 0,
			archived: { unread: 0, unseen: 0 },
			repeats: [],
		})
		expect(summary().mornings.map(({ opened }) => opened)).toEqual(
			Array.from({ length: 7 }, () => false),
		)
		expect(weeklyNotice(summary())).toBeNull()
	})

	describe('weeklyNotice', () => {
		it('does not send for an idle week, even with mornings and repeat data', () => {
			const idle = summary()

			expect(
				weeklyNotice({
					...idle,
					mornings: [{ day, opened: true }],
					repeats: [{ term: 'Repeat', isPrivate: false, times: 2 }],
				}),
			).toBeNull()
		})

		it('sends for a kept-only week and uses the Sunday, archive total and first repeat', () => {
			const kept = { ...summary('2026-11-19'), kept: 1 }
			const top = { term: 'Repeat', isPrivate: false, times: 3 }

			expect(weeklyNotice(kept)).toEqual({ day, added: 0, read: 0, archived: 0, top: null })
			expect(
				weeklyNotice({
					...kept,
					added: 5,
					read: 4,
					archived: { unread: 1, unseen: 2 },
					repeats: [top, { term: 'Another', times: 2, isPrivate: false }],
				}),
			).toEqual({ day, added: 5, read: 4, archived: 3, top })
		})
	})
})
