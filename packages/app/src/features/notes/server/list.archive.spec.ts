// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { afterEach, beforeEach, describe, expect, it, setSystemTime } from 'bun:test'
import { noteRowFactory } from '#tests/factories/notes'
import { createTestDb, type TestDb } from '#tests/setup/db'

import { toNoteRow } from './first-page'
import { listNotes } from './list'

const createdAt = new Date('2026-11-12T08:00:00Z')

const firstShownAt = new Date('2026-11-20T08:00:00Z')

const unseenDeadline = new Date('2026-11-26T00:00:00Z')

const unreadDeadline = new Date('2026-11-27T00:00:00Z')

const restoredAt = new Date('2026-11-27T08:00:00Z')

interface NoteIds {
	unread: number
	unseen: number
	manual: number
	restored: number
}

describe('listNotes archive reasons', () => {
	let db: TestDb
	let ids: NoteIds

	beforeEach(async () => {
		setSystemTime(new Date('2026-11-28T08:00:00Z'))
		;({ db } = await createTestDb())

		const notes = noteRowFactory.transient({ db }).params({ createdAt })

		const unread = await notes.create({
			status: 'archived',
			text: 'Semaphore',
			firstShownAt,
			expiresAt: unreadDeadline,
			updatedAt: unreadDeadline,
		})

		const unseen = await notes.create({
			status: 'archived',
			firstShownAt: null,
			expiresAt: unseenDeadline,
			updatedAt: unseenDeadline,
		})

		const manual = await notes.create({
			status: 'archived',
			firstShownAt,
			expiresAt: null,
			updatedAt: unreadDeadline,
		})

		const restored = await notes.create({
			status: 'ready',
			firstShownAt,
			expiresAt: unreadDeadline,
			updatedAt: restoredAt,
		})

		ids = { unread: unread.id, unseen: unseen.id, manual: manual.id, restored: restored.id }
	})

	afterEach(() => {
		setSystemTime()
	})

	it('flags expiry archives by whether the note was shown, and leaves a restored note unflagged', () => {
		const listed = listNotes(db, {}).notes.map(({ id, archive }) => [id, archive])

		expect(listed).toEqual([
			[ids.restored, null],
			[ids.manual, null],
			[ids.unseen, 'unseen'],
			[ids.unread, 'unread'],
		])
	})

	it('keeps the reasons when filtering for archived notes and serializing the rows', () => {
		const page = listNotes(db, { status: 'archived' })
		const listed = page.notes.map(toNoteRow).map(({ id, archive }) => [id, archive])

		expect(listed).toEqual([
			[ids.manual, null],
			[ids.unseen, 'unseen'],
			[ids.unread, 'unread'],
		])
	})

	it('finds an archived note with its reason under the archive filter', () => {
		const page = listNotes(db, { status: 'archived', q: 'semaphore' })

		expect(page).toMatchObject({ notes: [{ id: ids.unread, archive: 'unread' }], total: 1 })
	})
})
