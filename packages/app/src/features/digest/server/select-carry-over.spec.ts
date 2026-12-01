// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import type { Database } from 'bun:sqlite'
import { afterEach, beforeEach, describe, expect, it, jest, setSystemTime } from 'bun:test'
import { explanationRowFactory } from '#tests/factories/explanations'
import { noteRowFactory } from '#tests/factories/notes'
import { termRowFactory } from '#tests/factories/terms'
import { createTestDb, type TestDb } from '#tests/setup/db'
import { asc, eq } from 'drizzle-orm'

import { digestItems, digests } from '#/server/db/schema/digests'
import { notes } from '#/server/db/schema/notes'

import { selectDigest, type SelectDigestInput } from './select'

const day = '2026-11-21'

const nextDay = '2026-11-22'

const scheduledAt = new Date(`${day}T08:30:00Z`)

const scheduledNext = new Date(`${nextDay}T08:30:00Z`)

describe('selectDigest', () => {
	let sqlite: Database
	let db: TestDb

	beforeEach(async () => {
		;({ sqlite, db } = await createTestDb())
		jest.useFakeTimers({ now: scheduledAt })
	})

	afterEach(() => {
		jest.useRealTimers()
		sqlite.close()
	})

	async function noteWithCard(values: Partial<typeof notes.$inferInsert> = {}) {
		const note = await noteRowFactory.transient({ db }).create({ status: 'ready', ...values })
		await explanationRowFactory.transient({ db }).create({ noteId: note.id })

		return note.id
	}

	function select(overrides: Partial<SelectDigestInput> = {}) {
		return selectDigest(db, {
			day,
			timeZone: 'UTC',
			now: new Date(),
			limit: 2,
			researchedNow: new Set(),
			...overrides,
		})
	}

	function storedItems(digestId: number) {
		return db
			.select()
			.from(digestItems)
			.where(eq(digestItems.digestId, digestId))
			.orderBy(asc(digestItems.position))
			.all()
	}

	function showingTimes() {
		return db
			.select({ firstShownAt: notes.firstShownAt })
			.from(notes)
			.orderBy(asc(notes.id))
			.all()
			.map(({ firstShownAt }) => firstShownAt)
	}

	it.each([
		['untouched', null],
		['understood', 'understood'],
	] as const)(
		'carries over the remaining notes when the first note was %s',
		async (_label, action) => {
			const term = await termRowFactory.transient({ db }).create()
			const first = await noteWithCard({ termId: term.id })
			const second = await noteWithCard()
			const third = await noteWithCard()

			const initial = select()
			expect(initial).toMatchObject({ noteIds: [first, second], carriedOver: [third] })

			if (action !== null) {
				db.update(digestItems).set({ action }).where(eq(digestItems.noteId, first)).run()
			}

			setSystemTime(scheduledNext)
			const newNote = await noteWithCard()
			const repeat = await noteWithCard({ termId: term.id })

			expect(select({ day: nextDay })).toMatchObject({
				noteIds: [repeat, third],
				carriedOver: action === null ? [newNote, first, second] : [newNote, second],
			})
		},
	)

	it('sets the showing time once and leaves carried-over notes untouched', async () => {
		const earlier = new Date('2026-11-20T08:30:00Z')
		const alreadyShown = await noteWithCard({ firstShownAt: earlier, isPrivate: true })
		const first = await noteWithCard()
		const next = await noteWithCard()

		expect(select()).toMatchObject({ noteIds: [alreadyShown, first], carriedOver: [next] })
		expect(showingTimes()).toEqual([earlier, scheduledAt, null])
	})

	it('keeps the stored items and positions when a note was acted on and another became ready', async () => {
		const regular = await noteWithCard()
		const privateNote = await noteWithCard({ isPrivate: true })
		const initial = select()
		expect(initial).toMatchObject({
			day,
			created: true,
			noteIds: [privateNote, regular],
			carriedOver: [],
		})
		expect(storedItems(initial.digestId)).toMatchObject([
			{ noteId: privateNote, position: 0, action: null },
			{ noteId: regular, position: 1, action: null },
		])
		const originalDigest = db.select().from(digests).all()
		expect(originalDigest).toMatchObject([{ id: initial.digestId, day }])

		setSystemTime(new Date(`${day}T09:30:00Z`))
		db.update(digestItems)
			.set({ action: 'understood' })
			.where(eq(digestItems.noteId, privateNote))
			.run()
		const originalItems = storedItems(initial.digestId)
		const newNote = await noteWithCard()

		expect(select({ limit: 5 })).toEqual({ ...initial, created: false, carriedOver: [newNote] })
		expect(db.select().from(digests).all()).toEqual(originalDigest)
		expect(storedItems(initial.digestId)).toEqual(originalItems)
		expect(showingTimes()).toEqual([scheduledAt, scheduledAt, null])
	})

	it('writes an empty digest when none are ready and keeps it empty when a card becomes ready', async () => {
		const empty = select()
		expect(empty).toMatchObject({ created: true, noteIds: [], carriedOver: [] })
		expect(db.select().from(digests).all()).toMatchObject([{ id: empty.digestId, day }])
		expect(storedItems(empty.digestId)).toEqual([])

		const newNote = await noteWithCard()

		expect(select()).toEqual({ ...empty, created: false, carriedOver: [newNote] })
		expect(storedItems(empty.digestId)).toEqual([])
		expect(showingTimes()).toEqual([null])
	})

	it('keeps a digest empty on the same day after an initial limit of zero', async () => {
		const noteId = await noteWithCard()
		const empty = select({ limit: 0 })

		expect(empty).toMatchObject({ created: true, noteIds: [], carriedOver: [noteId] })
		expect(select()).toEqual({ ...empty, created: false })
		expect(storedItems(empty.digestId)).toEqual([])
		expect(showingTimes()).toEqual([null])
	})

	it.each([
		['before', '2026-11-23T14:59:59.999Z', true],
		['at', '2026-11-23T15:00:00.000Z', false],
	] as const)(
		'places a note expiring %s the scheduled day’s local bound',
		async (_label, expires, expiring) => {
			const first = await noteWithCard()
			const withDeadline = await noteWithCard({ expiresAt: new Date(expires) })
			setSystemTime(scheduledNext)

			const result = select({ timeZone: 'Asia/Tokyo' })

			expect(result).toMatchObject({
				day,
				noteIds: expiring ? [withDeadline, first] : [first, withDeadline],
			})
			expect(showingTimes()).toEqual([scheduledNext, scheduledNext])
		},
	)
})
