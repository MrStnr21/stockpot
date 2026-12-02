// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import type { Database } from 'bun:sqlite'
import { afterEach, beforeEach, describe, expect, it } from 'bun:test'
import { digestItemRowFactory, digestRowFactory } from '#tests/factories/digests'
import { explanationRowFactory } from '#tests/factories/explanations'
import { noteRowFactory } from '#tests/factories/notes'
import { createTestDb, type TestDb } from '#tests/setup/db'
import { asc } from 'drizzle-orm'

import { digestItems } from '#/server/db/schema/digests'
import { notes } from '#/server/db/schema/notes'

import { extendDigest } from './extend'

const day = '2026-11-19'

const now = new Date('2026-11-19T08:30:00Z')

const options = { now, timeZone: 'UTC', limit: 2, researchedNow: new Set<number>() }

describe('extendDigest', () => {
	let db: TestDb
	let sqlite: Database
	let digestId: number

	beforeEach(async () => {
		;({ db, sqlite } = await createTestDb())
		;({ id: digestId } = await digestRowFactory.transient({ db }).create({ day }))
	})

	afterEach(() => {
		sqlite.close()
	})

	it('appends consecutive positions in carry-over order, one batch at a time', async () => {
		const factory = noteRowFactory.transient({ db })
		const shownAt = new Date('2026-11-17T20:00:00Z')
		const stored = await factory.create({ firstShownAt: shownAt })
		const ordinary = await factory.create({ createdAt: now })
		const expiring = await factory.create({ expiresAt: new Date('2026-11-20T00:00:00Z') })
		const work = await factory.create({ isPrivate: true, firstShownAt: shownAt })
		const rows = [stored, ordinary, expiring, work]

		await digestItemRowFactory
			.transient({ db })
			.create({ digestId, noteId: stored.id, position: 3 })
		await Promise.all(
			rows.map(async ({ id }) => explanationRowFactory.transient({ db }).create({ noteId: id })),
		)

		const first = extendDigest(db, { ...options, digestId })
		const second = extendDigest(db, { ...options, digestId })
		const third = extendDigest(db, { ...options, digestId })
		const items = db.select().from(digestItems).orderBy(asc(digestItems.position)).all()

		const shown = db
			.select({ id: notes.id, at: notes.firstShownAt })
			.from(notes)
			.orderBy(asc(notes.id))
			.all()

		expect([first, second, third]).toEqual([{ added: 2 }, { added: 1 }, { added: 0 }])
		expect(items.map(({ noteId, position, action }) => [noteId, position, action])).toEqual([
			[stored.id, 3, null],
			[work.id, 4, null],
			[expiring.id, 5, null],
			[ordinary.id, 6, null],
		])
		expect(shown).toEqual([
			{ id: stored.id, at: shownAt },
			{ id: ordinary.id, at: now },
			{ id: expiring.id, at: now },
			{ id: work.id, at: shownAt },
		])
	})

	it('rejects an older or future digest and treats the current empty digest as a no-op', async () => {
		const factory = digestRowFactory.transient({ db })
		const older = await factory.create({ day: '2026-11-18' })
		const future = await factory.create({ day: '2026-11-20' })

		expect(() => extendDigest(db, { ...options, digestId: older.id })).toThrow(
			expect.objectContaining({
				status: 409,
				details: { code: 'not_current', message: 'This is no longer the current digest.' },
			}),
		)
		expect(() => extendDigest(db, { ...options, digestId: future.id })).toThrow()
		expect(extendDigest(db, { ...options, digestId })).toEqual({ added: 0 })
		expect(db.select().from(digestItems).all()).toEqual([])
	})
})
