// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { afterEach, beforeEach, describe, expect, it, setSystemTime } from 'bun:test'
import { digestItemRowFactory, digestRowFactory } from '#tests/factories/digests'
import { explanationRowFactory } from '#tests/factories/explanations'
import { noteRowFactory } from '#tests/factories/notes'
import { createTestDb, type TestDb } from '#tests/setup/db'
import { eq } from 'drizzle-orm'

import { digestActions } from '#/server/db/schema/digests'
import { notes } from '#/server/db/schema/notes'

import { archiveByTtl } from './archive'

const day = '2026-11-28'

const now = new Date(`${day}T08:30:00Z`)

const old = new Date('2026-11-13T00:00:00Z')

const oldShown = new Date('2026-11-21T23:59:59.999Z')

const staleDeadline = new Date('2026-11-27T00:00:00Z')

describe('archiveByTtl', () => {
	let database: Awaited<ReturnType<typeof createTestDb>>
	let db: TestDb

	async function note(values: Partial<typeof notes.$inferInsert> = {}) {
		return noteRowFactory.transient({ db }).create({ createdAt: old, updatedAt: old, ...values })
	}

	function saved(id: number) {
		return db.select().from(notes).where(eq(notes.id, id)).get()
	}

	function run(held: ReadonlySet<number> = new Set()) {
		return archiveByTtl(db, { day, timeZone: 'UTC', held: () => held })
	}

	beforeEach(async () => {
		database = await createTestDb()
		;({ db } = database)
		setSystemTime(now)
	})

	afterEach(() => {
		setSystemTime()
		database.sqlite.close()
	})

	it.each([
		{ firstShownAt: oldShown, status: 'archived', expiresAt: new Date(day), unread: 1 },
		{
			firstShownAt: new Date('2026-11-22T00:00:00Z'),
			status: 'ready',
			expiresAt: new Date('2026-11-29T00:00:00Z'),
			unread: 0,
		},
	])('uses the seven-day boundary for a shown note at $firstShownAt', async (row) => {
		const { firstShownAt, status, expiresAt, unread } = row
		const { id } = await note({ status: 'ready', firstShownAt })

		expect(run()).toEqual({ unread, unseen: 0, deadlines: 1 - unread })
		expect(saved(id)).toMatchObject({ status, expiresAt, updatedAt: unread === 1 ? now : old })
	})

	it.each([
		{
			createdAt: new Date('2026-11-14T23:59:59.999Z'),
			status: 'archived',
			expiresAt: new Date(day),
			unseen: 1,
		},
		{
			createdAt: new Date('2026-11-15T00:00:00Z'),
			status: 'new',
			expiresAt: new Date('2026-11-29T00:00:00Z'),
			unseen: 0,
		},
	])('uses the fourteen-day boundary for an unseen note created at $createdAt', async (row) => {
		const { createdAt, status, expiresAt, unseen } = row
		const { id } = await note({ createdAt, updatedAt: createdAt })

		expect(run()).toEqual({ unread: 0, unseen, deadlines: 1 - unseen })
		expect(saved(id)).toMatchObject({
			status,
			expiresAt,
			updatedAt: unseen === 1 ? now : createdAt,
		})
	})

	it.each(['new', 'failed', 'ready'] as const)(
		'archives an unseen %s note without a card',
		async (status) => {
			const { id } = await note({ status })

			expect(run()).toEqual({ unread: 0, unseen: 1, deadlines: 0 })
			expect(saved(id)).toMatchObject({
				status: 'archived',
				expiresAt: new Date('2026-11-27T00:00:00Z'),
				updatedAt: now,
			})
		},
	)

	it('clears deadlines of held notes and leaves their status and activity intact', async () => {
		const queued = await note({ status: 'queued', expiresAt: staleDeadline })
		const researching = await note({ status: 'researching', expiresAt: staleDeadline })
		const deeper = await note({ status: 'ready', expiresAt: staleDeadline })
		const held = new Set([deeper.id])

		expect(run(held)).toEqual({ unread: 0, unseen: 0, deadlines: 3 })
		expect(run(held)).toEqual({ unread: 0, unseen: 0, deadlines: 0 })
		expect(saved(queued.id)).toEqual({ ...queued, expiresAt: null })
		expect(saved(researching.id)).toEqual({ ...researching, expiresAt: null })
		expect(saved(deeper.id)).toEqual({ ...deeper, expiresAt: null })
	})

	it.each([{ status: 'ready', keptAt: old }, { status: 'read' }] as const)(
		'clears the deadline of an already read or kept note ($status)',
		async (values) => {
			const original = await note({ ...values, expiresAt: staleDeadline })

			expect(run()).toEqual({ unread: 0, unseen: 0, deadlines: 1 })
			expect(saved(original.id)).toEqual({ ...original, expiresAt: null })
		},
	)

	it.each(digestActions)('clears the deadline after the digest action %s', async (action) => {
		const original = await note({
			status: 'ready',
			firstShownAt: oldShown,
			expiresAt: staleDeadline,
		})

		const digest = await digestRowFactory
			.transient({ db })
			.create({ day: '2026-11-21', createdAt: oldShown })

		await digestItemRowFactory
			.transient({ db })
			.create({ noteId: original.id, digestId: digest.id, position: 0, action, actedAt: oldShown })

		expect(run()).toEqual({ unread: 0, unseen: 0, deadlines: 1 })
		expect(saved(original.id)).toEqual({ ...original, expiresAt: null })
	})

	it('leaves deleted and previously archived notes intact', async () => {
		const deleted = await note({ status: 'ready', deletedAt: old, expiresAt: staleDeadline })
		const readThenDeleted = await note({ status: 'read', deletedAt: old, expiresAt: staleDeadline })
		const archivedByHand = await note({ status: 'archived' })
		const archivedByTtl = await note({ status: 'archived', expiresAt: staleDeadline })

		expect(run()).toEqual({ unread: 0, unseen: 0, deadlines: 0 })
		expect(saved(deleted.id)).toEqual(deleted)
		expect(saved(readThenDeleted.id)).toEqual(readThenDeleted)
		expect(saved(archivedByHand.id)).toEqual(archivedByHand)
		expect(saved(archivedByTtl.id)).toEqual(archivedByTtl)
	})

	it('recomputes a restored note’s deadline from its recent change', async () => {
		const restored = await note({
			status: 'ready',
			firstShownAt: oldShown,
			expiresAt: staleDeadline,
			updatedAt: new Date('2026-11-25T00:00:00Z'),
		})

		expect(run()).toEqual({ unread: 0, unseen: 0, deadlines: 1 })
		expect(saved(restored.id)).toEqual({ ...restored, expiresAt: new Date('2026-12-02T00:00:00Z') })
	})

	it('recomputes the deadline from the newest card level', async () => {
		const original = await note({ status: 'ready', firstShownAt: oldShown })
		const cards = explanationRowFactory.transient({ db }).params({ noteId: original.id })
		const newer = new Date('2026-11-26T00:00:00Z')
		await cards.create({ depth: 2, createdAt: newer, updatedAt: newer })
		await cards.create({ depth: 1, createdAt: old, updatedAt: old })

		expect(run()).toEqual({ unread: 0, unseen: 0, deadlines: 1 })
		expect(saved(original.id)).toEqual({ ...original, expiresAt: new Date('2026-12-03T00:00:00Z') })
	})

	it('writes the passed deadline without archiving a note already in the run day’s digest', async () => {
		const original = await note({ status: 'ready', firstShownAt: oldShown })
		const digest = await digestRowFactory.transient({ db }).create({ day, createdAt: now })
		await digestItemRowFactory
			.transient({ db })
			.create({ noteId: original.id, digestId: digest.id, position: 0 })

		expect(run()).toEqual({ unread: 0, unseen: 0, deadlines: 1 })
		expect(saved(original.id)).toEqual({ ...original, expiresAt: new Date(day) })
	})

	it('archives private and public notes together and writes nothing on a same-day rerun', async () => {
		const publicNote = await note({ firstShownAt: oldShown })
		const privateNote = await note({ isPrivate: true, firstShownAt: oldShown })
		await note({ updatedAt: now })

		expect(run()).toEqual({ unread: 2, unseen: 0, deadlines: 1 })
		expect(saved(publicNote.id)).toMatchObject({ status: 'archived', updatedAt: now })
		expect(saved(privateNote.id)).toMatchObject({ status: 'archived', updatedAt: now })

		const snapshot = db.select().from(notes).orderBy(notes.id).all()
		const writes = database.sqlite.query('SELECT total_changes() AS count')
		const before = writes.get()
		setSystemTime(new Date(`${day}T23:00:00Z`))

		expect(run()).toEqual({ unread: 0, unseen: 0, deadlines: 0 })
		expect(db.select().from(notes).orderBy(notes.id).all()).toEqual(snapshot)
		expect(writes.get()).toEqual(before)
	})

	it('rolls back archives when a later deadline write fails', async () => {
		const due = await note({ firstShownAt: oldShown })
		const fresh = await note({ updatedAt: now })
		database.sqlite.run(`
			CREATE TEMP TRIGGER fail_deadline BEFORE UPDATE OF expires_at ON notes
			WHEN new.status <> 'archived' BEGIN
				SELECT RAISE(ABORT, 'deadline write failed');
			END
		`)

		expect(() => run()).toThrow('set "expires_at"')
		expect(saved(due.id)).toEqual(due)
		expect(saved(fresh.id)).toEqual(fresh)
	})
})
