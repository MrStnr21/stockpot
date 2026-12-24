// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import type { Database } from 'bun:sqlite'
import { afterEach, beforeEach, describe, expect, it, mock, spyOn } from 'bun:test'
import { digestItemRowFactory, digestRowFactory, todayCardFactory } from '#tests/factories/digests'
import { explanationRowFactory } from '#tests/factories/explanations'
import { noteRowFactory } from '#tests/factories/notes'
import { termRowFactory } from '#tests/factories/terms'
import { createTestDb, type TestDb } from '#tests/setup/db'

import { digests } from '#/server/db/schema/digests'

import { selectDigest } from './select'
import { readToday, type TodayDependencies } from './today'

const now = new Date('2026-11-18T23:30:00Z')

const day = '2026-11-19'

const input = { now, timeZone: 'Asia/Yerevan', digestTime: '09:15', limit: 7 }

const researchedNow = new Set<number>()

describe('readToday', () => {
	let db: TestDb
	let sqlite: Database

	beforeEach(async () => {
		;({ db, sqlite } = await createTestDb())
	})

	afterEach(() => {
		mock.restore()
		sqlite.close()
	})

	function view(
		cardOf: TodayDependencies['cardOf'] = (noteId: number) => todayCardFactory.build({ noteId }),
	) {
		return readToday({ db, researchedNow: () => researchedNow, cardOf }, input)
	}

	it('answers an empty view without selecting or creating a digest', async () => {
		const note = await noteRowFactory.transient({ db }).create()
		await explanationRowFactory.transient({ db }).create({ noteId: note.id })

		expect(view()).toEqual({
			digest: null,
			items: [],
			tomorrow: { count: 0, terms: [] },
			timeZone: input.timeZone,
			digestTime: input.digestTime,
			limit: input.limit,
		})
		expect(db.select().from(digests).all()).toEqual([])
	})

	it('uses the latest digest through the local day and leaves future digests alone', async () => {
		const factory = digestRowFactory.transient({ db })
		const previous = await factory.create({ day: '2026-11-18' })
		await factory.create({ day: '2026-11-20' })

		expect(view().digest).toEqual({ id: previous.id, day: previous.day, isOpened: false })

		const current = await factory.create({ day, openedAt: now })

		expect(view().digest).toEqual({ id: current.id, day, isOpened: true })
	})

	it('keeps recorded actions visible and derives or hides unacted rows from the note', async () => {
		const digest = await digestRowFactory.transient({ db }).create({ day })
		const factory = noteRowFactory.transient({ db })
		const deleted = await factory.create({ deletedAt: now, text: 'Dismissed term' })
		const hiddenDeleted = await factory.create({ deletedAt: now })
		const archived = await factory.create({ status: 'archived' })
		const read = await factory.create({ status: 'read', keptAt: now })
		const kept = await factory.create({ keptAt: now })
		const open = await factory.create()
		const noCard = await factory.create()
		const rows = [deleted, hiddenDeleted, archived, read, kept, open, noCard]

		await Promise.all(
			rows.map(async ({ id }, position) =>
				digestItemRowFactory.transient({ db }).create({
					digestId: digest.id,
					noteId: id,
					position,
					action: id === deleted.id ? 'dismissed' : null,
				}),
			),
		)

		const result = view((noteId) =>
			noteId === deleted.id || noteId === noCard.id ? null : todayCardFactory.build({ noteId }),
		)

		expect(
			result.items.map(({ card, position, action, actedBy }) => [
				card.noteId,
				position,
				action,
				actedBy,
			]),
		).toEqual([
			[deleted.id, 0, 'dismissed', 'today'],
			[read.id, 3, 'understood', 'elsewhere'],
			[kept.id, 4, 'kept', 'elsewhere'],
			[open.id, 5, null, null],
		])
		expect(result.items[0]?.card.title).toBe(deleted.text)
	})

	it('uses the carry-over order and only reads the first six terms', async () => {
		const factory = noteRowFactory.transient({ db })
		const privateNote = await factory.create({ isPrivate: true, text: 'Private term' })
		const leaving = await factory.create({ expiresAt: new Date('2026-11-20T00:00:00Z') })
		const rest = await factory.createList(7, { createdAt: now })
		const all = [...rest, leaving, privateNote]

		await Promise.all(
			all.map(async ({ id }) => explanationRowFactory.transient({ db }).create({ noteId: id })),
		)

		const [stored] = rest

		const digest = await digestRowFactory.transient({ db }).create({ day })
		await digestItemRowFactory
			.transient({ db })
			.create({ digestId: digest.id, noteId: stored.id, position: 0 })

		const selection = selectDigest(db, { ...input, day, researchedNow })
		const byId = new Map(all.map(({ id, text }) => [id, text]))
		const terms = selection.carriedOver.slice(0, 6).flatMap((id) => byId.get(id) ?? [])

		expect(view().tomorrow).toEqual({ count: 8, terms })
		expect(terms.slice(0, 2)).toEqual([privateNote.text, leaving.text])
	})

	it('loads the item rows, notes and deepest card data with one joined statement', async () => {
		const digest = await digestRowFactory.transient({ db }).create({ day })
		const rows = await noteRowFactory.transient({ db }).createList(3)

		await Promise.all(
			rows.map(async ({ id }, position) =>
				digestItemRowFactory
					.transient({ db })
					.create({ digestId: digest.id, noteId: id, position }),
			),
		)

		const querySpy = spyOn(sqlite, 'query')
		expect(view().items).toHaveLength(3)

		const queries = querySpy.mock.calls.map(([query]) => query)
		const itemQueries = queries.filter((query) => query.includes('from "digest_items" inner join'))

		expect(itemQueries).toHaveLength(1)
		expect(itemQueries[0]).toMatch(/join "notes".*join "explanations"/u)
		expect(itemQueries[0]).toContain('max("explanations"."depth")')
	})

	it.each([
		[true, 2],
		[false, null],
	] as const)(
		'uses repeat, expiry and research in priority order, with a level for a word (%p)',
		async (isWord, level) => {
			const digest = await digestRowFactory.transient({ db }).create({ day })
			const term = await termRowFactory.transient({ db }).create()
			const factory = noteRowFactory.transient({ db })
			await factory.create({ termId: term.id, firstShownAt: new Date('2026-11-15T00:00:00Z') })

			const expiresAt = new Date('2026-11-21T00:00:00Z')
			const repeat = await factory.create({ termId: term.id, createdAt: now, expiresAt })
			const leaving = await factory.create({ expiresAt })
			const research = await factory.create()
			const privateNote = await factory.create({ isPrivate: true })
			const rows = [repeat, leaving, research, privateNote]

			await Promise.all(
				rows.map(async ({ id }, position) =>
					digestItemRowFactory
						.transient({ db })
						.create({ digestId: digest.id, noteId: id, position }),
				),
			)

			await explanationRowFactory.transient({ db }).create({ noteId: repeat.id, depth: 2 })

			const result = readToday(
				{
					db,
					researchedNow: () => new Set([repeat.id, leaving.id, research.id]),
					cardOf: (noteId) =>
						todayCardFactory.build({
							noteId,
							isPrivate: noteId === privateNote.id,
							canGoDeeper: isWord,
						}),
				},
				input,
			)

			expect(result.items.map(({ card }) => card.reason)).toEqual([
				{ kind: 'repeat', level },
				{ kind: 'leaves', at: expiresAt.toISOString() },
				{ kind: 'researchNow' },
				null,
			])
			expect(result.items[3]?.card.isPrivate).toBe(true)
		},
	)
})
