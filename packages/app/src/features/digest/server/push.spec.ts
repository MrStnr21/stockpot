// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import type { Database } from 'bun:sqlite'
import { afterEach, beforeEach, describe, expect, it, mock } from 'bun:test'
import { noteRowFactory } from '#tests/factories/notes'
import { createTestDb, type TestDb } from '#tests/setup/db'

import { digestNotice } from './push'

describe('digestNotice', () => {
	let sqlite: Database
	let db: TestDb

	beforeEach(async () => {
		;({ db, sqlite } = await createTestDb())
	})

	afterEach(() => {
		sqlite.close()
	})

	it('preserves digest order and privacy, and counts minutes only for existing, active notes', async () => {
		const factory = noteRowFactory.transient({ db })
		const first = await factory.create()
		const privateNote = await factory.create({ isPrivate: true })
		const untimed = await factory.create()
		const deleted = await factory.create({ deletedAt: new Date('2026-11-21T08:00:00Z') })
		const minutesOf = mock((id: number) => (id === untimed.id ? null : id))

		expect(
			digestNotice(db, [privateNote.id, deleted.id, untimed.id, -1, first.id], minutesOf),
		).toEqual({
			notes: [
				{ term: privateNote.text, isPrivate: true },
				{ term: untimed.text, isPrivate: false },
				{ term: first.text, isPrivate: false },
			],
			minutes: privateNote.id + first.id,
		})
		expect(minutesOf.mock.calls).toEqual([[privateNote.id], [untimed.id], [first.id]])
	})

	it('returns an empty notice for an empty selection', () => {
		const minutesOf = mock(() => 1)

		expect(digestNotice(db, [], minutesOf)).toEqual({ notes: [], minutes: 0 })
		expect(minutesOf).not.toHaveBeenCalled()
	})
})
