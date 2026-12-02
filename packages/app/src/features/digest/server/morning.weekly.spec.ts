// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import type { Database } from 'bun:sqlite'
import {
	afterEach,
	beforeEach,
	describe,
	expect,
	it,
	mock,
	setSystemTime,
	spyOn,
	type Mock,
} from 'bun:test'
import { explanationRowFactory } from '#tests/factories/explanations'
import { noteRowFactory } from '#tests/factories/notes'
import { createTestDb, type TestDb } from '#tests/setup/db'

import { digestItems, digests } from '#/server/db/schema/digests'
import { notes } from '#/server/db/schema/notes'
import { log } from '#/server/log'

import { createMorningDigestJob } from './morning'
import type { DigestNotice } from './push'
import type { WeeklyNotice } from './weekly'

const sunday = '2026-11-22'

const sundayMorning = new Date('2026-11-22T08:30:00Z')

const captured = new Date('2026-11-19T12:00:00Z')

describe('createMorningDigestJob', () => {
	let sqlite: Database
	let db: TestDb
	let timeZone: Mock<() => string>
	let notify: Mock<(notice: DigestNotice) => Promise<void>>
	let notifyWeekly: Mock<(notice: WeeklyNotice) => Promise<void>>
	let info: Mock<typeof log.info>
	let warn: Mock<typeof log.warn>
	let morning: ReturnType<typeof createMorningDigestJob>

	beforeEach(async () => {
		setSystemTime(sundayMorning)
		;({ sqlite, db } = await createTestDb())
		timeZone = mock(() => 'UTC')
		notify = mock()
		notifyWeekly = mock()
		info = spyOn(log, 'info').mockReturnValue()
		warn = spyOn(log, 'warn').mockReturnValue()
		morning = createMorningDigestJob({
			db,
			limit: () => 2,
			timeZone,
			held: () => new Set(),
			researchedNow: () => new Set(),
			minutesOf: () => null,
			notify,
			notifyWeekly,
		})
	})

	afterEach(() => {
		mock.restore()
		sqlite.close()
		setSystemTime()
	})

	async function addReadyCard() {
		const note = await noteRowFactory.transient({ db }).create({
			createdAt: captured,
			updatedAt: captured,
			status: 'ready',
		})

		await explanationRowFactory.transient({ db }).create({
			noteId: note.id,
			createdAt: captured,
			updatedAt: captured,
		})

		return note
	}

	async function runMorning(day = sunday) {
		return morning.run({ day }, { id: 1, attempt: 1, signal: new AbortController().signal })
	}

	it('counts Sunday TTL archives and sends the weekly push after the digest exactly once', async () => {
		const due = new Date('2026-11-15T08:00:00Z')
		await noteRowFactory.transient({ db }).create({
			status: 'ready',
			createdAt: due,
			updatedAt: due,
			firstShownAt: due,
		})
		await addReadyCard()

		await runMorning()
		await runMorning()

		expect(notify).toHaveBeenCalledTimes(1)
		expect(notifyWeekly.mock.calls).toEqual([
			[{ day: sunday, added: 1, read: 0, archived: 1, top: null }],
		])
		expect(notify.mock.invocationCallOrder[0]).toBeLessThan(
			notifyWeekly.mock.invocationCallOrder[0],
		)
		expect(info.mock.calls.filter(([message]) => message === 'Counted the week')).toEqual([
			[
				'Counted the week',
				{ day: sunday, added: 1, read: 0, kept: 0, unread: 1, unseen: 0, repeats: 0 },
			],
		])
		expect(timeZone).toHaveBeenCalledTimes(2)
		expect(warn).not.toHaveBeenCalled()
	})

	it.each(['2026-11-21', '2026-11-23'])('does not send the weekly push on %s', async (day) => {
		setSystemTime(new Date(`${day}T08:30:00Z`))
		await addReadyCard()

		await runMorning(day)

		expect(notify).toHaveBeenCalledTimes(1)
		expect(notifyWeekly).not.toHaveBeenCalled()
	})

	it('sends once for an empty selection when the run catches up on Sunday afternoon', async () => {
		setSystemTime(new Date('2026-11-22T17:30:00Z'))
		await noteRowFactory.transient({ db }).create({
			status: 'read',
			createdAt: captured,
			updatedAt: captured,
		})

		await runMorning()
		await runMorning()

		expect(notify).not.toHaveBeenCalled()
		expect(notifyWeekly.mock.calls).toEqual([
			[{ day: sunday, added: 1, read: 1, archived: 0, top: null }],
		])
	})

	it('skips an idle week without warning', async () => {
		await runMorning()

		expect(notifyWeekly).not.toHaveBeenCalled()
		expect(warn).not.toHaveBeenCalled()
	})

	describe('when delivery fails', () => {
		it.each(['rejects', 'throws'])(
			'keeps the digest and its push when notifyWeekly %s',
			async (failure) => {
				const note = await addReadyCard()
				const error = new Error(note.text)

				if (failure === 'rejects') {
					notifyWeekly.mockRejectedValue(error)
				} else {
					notifyWeekly.mockImplementation(() => {
						throw error
					})
				}

				await runMorning()
				await runMorning()

				expect(notify).toHaveBeenCalledTimes(1)
				expect(notifyWeekly).toHaveBeenCalledTimes(1)
				expect(db.select().from(digests).all()).toMatchObject([{ day: sunday }])
				expect(db.select().from(digestItems).all()).toMatchObject([{ noteId: note.id }])
				expect(warn.mock.calls).toEqual([['Could not send the weekly summary', { day: sunday }]])
			},
		)
	})

	describe('when counting fails', () => {
		beforeEach(() => {
			const select = spyOn(db, 'select')
			notify.mockImplementation(async () => {
				select.mockImplementationOnce(() => {
					throw new Error('Could not count the notes')
				})
			})
		})

		it('keeps the selected notes and the digest push', async () => {
			const note = await addReadyCard()

			await runMorning()

			expect(notify).toHaveBeenCalledTimes(1)
			expect(notifyWeekly).not.toHaveBeenCalled()
			expect(db.select().from(digestItems).all()).toMatchObject([{ noteId: note.id }])
			expect(db.select().from(notes).all()).toMatchObject([{ id: note.id }])
			expect(warn.mock.calls).toEqual([['Could not send the weekly summary', { day: sunday }]])
		})
	})
})
