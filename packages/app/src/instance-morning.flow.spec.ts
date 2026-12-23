// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import type { Database } from 'bun:sqlite'
import {
	afterEach,
	beforeEach,
	describe,
	expect,
	it,
	jest,
	mock,
	setSystemTime,
	spyOn,
	type Mock,
} from 'bun:test'
import { todayCardFactory } from '#tests/factories/digests'
import { explanationRowFactory } from '#tests/factories/explanations'
import { noteRowFactory } from '#tests/factories/notes'
import { createTestDb, type TestDb } from '#tests/setup/db'
import { eq } from 'drizzle-orm'

import { createMorningDigestJob } from '#/features/digest/server/morning'
import type { DigestNotice } from '#/features/digest/server/push'
import { readToday } from '#/features/digest/server/today'
import { digestMessage } from '#/features/push/server/messages'
import { digestItems } from '#/server/db/schema/digests'
import { notes } from '#/server/db/schema/notes'
import { log, type Logger } from '#/server/log'

function noNotes(): ReadonlySet<number> {
	return new Set()
}

describe('the morning digest and its push', () => {
	let sqlite: Database
	let db: TestDb
	let pushed: string[]
	let info: Mock<Logger['info']>

	async function noteWithCard(text: string, values: Partial<typeof notes.$inferInsert> = {}) {
		const at = new Date()
		const written = { createdAt: at, updatedAt: at }
		const note = await noteRowFactory.transient({ db }).create({ text, ...written, ...values })

		await explanationRowFactory.transient({ db }).create({ noteId: note.id, ...written })

		return note.id
	}

	/** Runs the day's job at 08:30 and returns what the push names and what Today then lists. */
	async function morning(day: string) {
		setSystemTime(new Date(`${day}T08:30:00Z`))
		pushed = []

		const job = createMorningDigestJob({
			db,
			limit: () => 3,
			timeZone: () => 'UTC',
			held: noNotes,
			researchedNow: noNotes,
			minutesOf: () => 1,
			notify: async (notice: DigestNotice) => {
				pushed.push(digestMessage(notice, 'en')?.body ?? '')
			},
			notifyWeekly: mock(),
		})

		// A second run of the same day must not notify again.
		for (const attempt of [1, 2]) {
			// oxlint-disable-next-line no-await-in-loop -- The runs follow each other.
			await job.run({ day }, { id: 1, attempt, signal: new AbortController().signal })
		}

		const { items } = readToday(
			{
				db,
				researchedNow: noNotes,
				cardOf: (noteId) => {
					const note = db.select().from(notes).where(eq(notes.id, noteId)).get()

					return todayCardFactory.build({ noteId, title: note?.text })
				},
			},
			{ now: new Date(), timeZone: 'UTC', digestTime: '08:30', limit: 3 },
		)

		return { pushed, today: items.map(({ card }) => card.title).join(', ') }
	}

	beforeEach(async () => {
		;({ sqlite, db } = await createTestDb())
		jest.useFakeTimers({ now: new Date('2026-11-17T12:00:00Z') })
		info = spyOn(log, 'info').mockImplementation(() => {
			// Keeps the job's log out of the spec output.
		})
	})

	afterEach(() => {
		info.mockRestore()
		jest.useRealTimers()
		sqlite.close()
	})

	it('adds a new note to the unread one once and leaves out the read and archived ones', async () => {
		const read = await noteWithCard('read')
		const archived = await noteWithCard('archived')
		await noteWithCard('unread')

		expect(await morning('2026-11-18')).toEqual({
			pushed: ['read, archived, unread'],
			today: 'read, archived, unread',
		})

		db.update(digestItems).set({ action: 'understood' }).where(eq(digestItems.noteId, read)).run()
		db.update(notes).set({ status: 'read' }).where(eq(notes.id, read)).run()
		db.update(notes).set({ status: 'archived' }).where(eq(notes.id, archived)).run()
		await noteWithCard('new')

		expect(await morning('2026-11-19')).toEqual({ pushed: ['new, unread'], today: 'new, unread' })
	})

	it.each([
		['private', true, '2026-11-19'],
		['about to leave', false, '2026-11-23'],
	])(
		'does not repeat a full digest of unread notes that are %s when a note is added',
		async (_label, isPrivate, nextDay) => {
			for (const text of ['first', 'second', 'third']) {
				// oxlint-disable-next-line no-await-in-loop -- The creation order is the digest's order.
				await noteWithCard(text, { isPrivate })
			}

			await morning('2026-11-18')
			await noteWithCard('new')

			const { pushed: messages, today } = await morning(nextDay)

			expect(today).toBe('new, first, second')
			expect(messages).toEqual([isPrivate ? 'new, a private note, a private note' : today])
		},
	)
})
