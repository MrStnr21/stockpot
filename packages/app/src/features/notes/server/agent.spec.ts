// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { beforeEach, describe, expect, it } from 'bun:test'
import { categoryRowFactory } from '#tests/factories/categories'
import { explanationRowFactory } from '#tests/factories/explanations'
import { noteRowFactory } from '#tests/factories/notes'
import { termRowFactory } from '#tests/factories/terms'
import { createTestDb, type TestDb } from '#tests/setup/db'
import { sql } from 'drizzle-orm'

import { encodeCursor } from '../schemas'
import { getAgentNote, listAgentNotes, selectAgentNotes, type AgentNoteQuery } from './agent'

const timeZone = 'America/New_York'

const from = new Date('2026-03-08T05:00:00Z')

const before = new Date('2026-03-09T04:00:00Z')

describe('notes for MCP', () => {
	let db: TestDb

	beforeEach(async () => {
		;({ db } = await createTestDb())
	})

	function page(query: AgentNoteQuery) {
		const result = listAgentNotes(db, query)

		if ('error' in result) {
			throw new Error('Expected a page of notes')
		}

		return result
	}

	it('lists yesterday within local midnight boundaries across a 23-hour DST day', async () => {
		const rows = noteRowFactory.transient({ db })
		await rows.create({ createdAt: new Date(from.getTime() - 1) })
		const first = await rows.create({ createdAt: from })
		const last = await rows.create({ createdAt: new Date(before.getTime() - 1) })
		await rows.create({ createdAt: before })

		const today = Temporal.Instant.from('2026-03-10T01:00:00Z')
			.toZonedDateTimeISO(timeZone)
			.toPlainDate()

		const yesterday = today.subtract({ days: 1 })

		const result = page({
			from: new Date(yesterday.toZonedDateTime(timeZone).epochMilliseconds),
			before: new Date(today.toZonedDateTime(timeZone).epochMilliseconds),
		})

		expect(result.notes.map(({ id, createdAt }) => ({ id, createdAt }))).toEqual([
			{ id: last.id, createdAt: '2026-03-09T03:59:59.999Z' },
			{ id: first.id, createdAt: '2026-03-08T05:00:00.000Z' },
		])
	})

	it('combines category and status filters with the range', async () => {
		const category = await categoryRowFactory.transient({ db }).create()
		const rows = noteRowFactory.transient({ db })
		const matching = await rows.create({ categoryId: category.id, status: 'read', createdAt: from })
		await rows.create({ categoryId: category.id, status: 'ready', createdAt: from })
		await rows.create({ status: 'read', createdAt: from })
		await rows.create({ categoryId: category.id, status: 'read', createdAt: before })

		const { notes, nextCursor } = page({ from, before, categoryId: category.id, status: 'read' })

		expect(notes.map(({ id }) => id)).toEqual([matching.id])
		expect(nextCursor).toBeNull()
	})

	it('continues through equal timestamps and excludes deleted notes even with a forged cursor', async () => {
		const rows = noteRowFactory.transient({ db }).params({ createdAt: from })
		const oldest = await rows.create()
		const deleted = await rows.create({ deletedAt: before })
		const newest = await rows.create()
		const first = page({ limit: 1 })
		const second = page({ limit: 1, cursor: first.nextCursor ?? '' })
		const forged = page({ cursor: encodeCursor({ createdAt: from, id: deleted.id + 1 }) })

		expect(first.notes.map(({ id }) => id)).toEqual([newest.id])
		expect(second.notes.map(({ id }) => id)).toEqual([oldest.id])
		expect(second.nextCursor).toBeNull()
		expect(forged.notes.map(({ id }) => id)).toEqual([oldest.id])
		expect(getAgentNote(db, deleted.id)).toBeUndefined()
		expect(getAgentNote(db, newest.id + 1)).toBeUndefined()
		expect(listAgentNotes(db, { cursor: 'invalid' })).toEqual({
			error: 'invalid_cursor',
			issues: ['cursor: Use the nextCursor of the previous page.'],
		})
	})

	it('returns note facts and keeps private text, URL and context out of both reads', async () => {
		const category = await categoryRowFactory.transient({ db }).create()
		const term = await termRowFactory.transient({ db }).create()

		const rows = noteRowFactory.transient({ db }).params({
			createdAt: from,
			url: 'https://example.test/',
			categoryId: category.id,
			termId: term.id,
		})

		const visible = await rows.create()
		const privateNote = await rows.create({ isPrivate: true, keptAt: from })
		const cards = explanationRowFactory.transient({ db }).params({ noteId: privateNote.id })
		await cards.create({ depth: 2, isDraft: true })
		await cards.create({ depth: 1 })
		await cards.create({ depth: 1, isDraft: true })

		const summary = {
			id: privateNote.id,
			createdAt: from.toISOString(),
			status: privateNote.status,
			private: true,
			kept: true,
			category: { id: category.id, name: category.name },
			term: term.term,
			text: null,
			url: null,
			hasContext: false,
			cardDepths: [1, 2],
		}

		const { notes } = page({})
		expect(notes[0]).toEqual(summary)
		expect(notes[1]).toMatchObject({
			id: visible.id,
			private: false,
			kept: false,
			text: visible.text,
			url: visible.url,
			hasContext: true,
			cardDepths: [],
		})
		expect(notes[1]).not.toHaveProperty('context')
		expect(getAgentNote(db, privateNote.id)).toEqual({ ...summary, context: null })
		expect(getAgentNote(db, visible.id)).toMatchObject({ context: visible.context })
	})

	it('uses 20 as the default page size and caps a page at 50 notes', async () => {
		await noteRowFactory.transient({ db }).createList(51)

		expect(page({}).notes).toHaveLength(20)
		expect(page({ limit: 80 }).notes).toHaveLength(50)
		expect(page({ limit: 50 }).nextCursor).not.toBeNull()
	})

	it.each<[AgentNoteQuery, string]>([
		[{}, 'notes_created_at_idx'],
		[{ status: 'ready' }, 'notes_status_created_at_idx'],
		[{ categoryId: 1 }, 'notes_category_id_created_at_idx'],
	])('uses the creation index for filters %j', (filters, index) => {
		const query = selectAgentNotes(
			db,
			{ ...filters, from, before },
			{ cursor: undefined, limit: 20 },
		)

		const plan = db.all<{ detail: string }>(sql`EXPLAIN QUERY PLAN ${query.getSQL()}`)

		expect(plan[0]?.detail).toContain(`USING INDEX ${index}`)
		expect(plan[0]?.detail).toContain('created_at>? AND created_at<?')
		expect(plan.map(({ detail }) => detail).join(' ')).not.toContain('TEMP B-TREE')
	})
})
