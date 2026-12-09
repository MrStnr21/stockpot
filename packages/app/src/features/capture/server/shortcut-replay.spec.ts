// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { describe, expect, it } from 'bun:test'
import { noteRowFactory } from '#tests/factories/notes'
import { createTestDb } from '#tests/setup/db'
import { sql } from 'drizzle-orm'

import { findShortcutReplay, selectShortcutReplay } from './shortcut-replay'

const { db } = await createTestDb()

const now = Date.parse('2026-12-01T12:00:00Z')

describe('Shortcut replay window', () => {
	it('matches only a live capture from the same privacy mode and URL in the last two minutes', async () => {
		const capture = { text: 'x'.repeat(300), context: null, url: null, private: false }

		const rows = noteRowFactory.transient({ db }).params({
			text: capture.text,
			context: capture.context,
			url: capture.url,
			source: 'shortcut',
			createdAt: new Date(now),
		})

		await rows.create({ source: 'web' })
		await rows.create({ isPrivate: true })
		await rows.create({ url: 'https://example.test/article' })
		await rows.create({ context: 'A different tail' })
		await rows.create({ deletedAt: new Date(now) })
		await rows.create({ createdAt: new Date(now + 60_000) })

		expect(findShortcutReplay(db, capture, now)).toBeNull()

		const { id } = await rows.create({ createdAt: new Date(now - 120_000) })

		expect(findShortcutReplay(db, capture, now)).toEqual({ id, status: 'new' })
		expect(findShortcutReplay(db, capture, now + 1)).toBeNull()
	})

	it('matches each selection by its context when the text and URL are shared', async () => {
		const text = 'y'.repeat(1000)
		const url = 'https://example.test/article'

		const rows = noteRowFactory.transient({ db }).params({
			text,
			url,
			source: 'shortcut',
			createdAt: new Date(now),
		})

		const first = await rows.create({ context: 'First tail' })
		const second = { text, url, context: 'Second tail', private: false }

		expect(findShortcutReplay(db, second, now)).toBeNull()

		const { id } = await rows.create({ context: second.context })

		expect(findShortcutReplay(db, second, now)).toEqual({ id, status: 'new' })
		expect(findShortcutReplay(db, { ...second, context: first.context }, now)).toEqual({
			id: first.id,
			status: 'new',
		})
	})

	it('bounds the actual replay query by the existing creation-time index', () => {
		const capture = { text: 'y'.repeat(1000), context: 'First tail', url: null, private: false }
		const query = selectShortcutReplay(db, capture, now).getSQL()
		const plan = db.all<{ detail: string }>(sql`EXPLAIN QUERY PLAN ${query}`)

		expect(plan.map(({ detail }) => detail)).toEqual([
			'SEARCH notes USING INDEX notes_created_at_idx (created_at>? AND created_at<?)',
		])
	})
})
