// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import type { Database } from 'bun:sqlite'
import { afterEach, beforeEach, describe, expect, it, jest, mock, spyOn, type Mock } from 'bun:test'
import { explanationRowFactory } from '#tests/factories/explanations'
import { noteRowFactory } from '#tests/factories/notes'
import { termRowFactory } from '#tests/factories/terms'
import { createTestDb, type TestDb } from '#tests/setup/db'

import type { notes } from '#/server/db/schema/notes'
import { log, type Logger } from '#/server/log'

import { signalRepeat, type RepeatSignalDependencies } from './repeats'

const capturedAt = new Date('2026-11-21T12:00:00Z')

const shownAt = new Date('2026-11-20T12:00:00Z')

describe('signalRepeat', () => {
	let sqlite: Database
	let db: TestDb
	let termId: number
	let deeper: Mock<RepeatSignalDependencies['deeper']>
	let info: Mock<Logger['info']>
	let warn: Mock<Logger['warn']>

	beforeEach(async () => {
		;({ sqlite, db } = await createTestDb())
		jest.useFakeTimers({ now: capturedAt })
		;({ id: termId } = await termRowFactory.transient({ db }).create())
		deeper = mock(async () => 'queued')
		info = spyOn(log, 'info').mockImplementation(() => {
			// Keep expected signal logs out of the test output.
		})
		warn = spyOn(log, 'warn').mockImplementation(() => {
			// Keep expected failures out of the test output.
		})
	})

	afterEach(() => {
		info.mockRestore()
		warn.mockRestore()
		jest.useRealTimers()
		sqlite.close()
	})

	async function earlierNote(values: Partial<typeof notes.$inferInsert> = {}) {
		return noteRowFactory.transient({ db }).create({
			termId,
			status: 'ready',
			firstShownAt: shownAt,
			createdAt: shownAt,
			...values,
		})
	}

	async function capture(values: Partial<typeof notes.$inferInsert> = {}) {
		return noteRowFactory.transient({ db }).create({ termId, ...values })
	}

	it.each([
		['shown', {}],
		['read without a showing time', { status: 'read', firstShownAt: null }],
	] as const)('queues the next level when the earlier note was %s', async (_label, values) => {
		const earlier = await earlierNote(values)
		await explanationRowFactory.transient({ db }).create({ noteId: earlier.id })
		const repeat = await capture()

		expect(await signalRepeat({ db, deeper }, repeat.id)).toEqual({
			noteId: repeat.id,
			earlierId: earlier.id,
			outcome: 'queued',
		})
		expect(deeper.mock.calls).toEqual([[earlier.id]])
	})

	it.each([
		['the earlier note was never shown', { firstShownAt: null }, {}],
		[
			'the earlier note was shown after the capture',
			{ firstShownAt: new Date(capturedAt.getTime() + 1) },
			{},
		],
		['the earlier note was deleted', { deletedAt: shownAt }, {}],
		['the captured note has no term', {}, { termId: null }],
		['the captured note was deleted', {}, { deletedAt: capturedAt }],
	] as const)('skips the signal when %s', async (_label, earlierValues, captureValues) => {
		await earlierNote(earlierValues)
		const note = await capture(captureValues)

		expect(await signalRepeat({ db, deeper }, note.id)).toEqual({
			noteId: note.id,
			earlierId: null,
			outcome: 'not_repeat',
		})
		expect(deeper).not.toHaveBeenCalled()
		expect(info).not.toHaveBeenCalled()
		expect(warn).not.toHaveBeenCalled()
	})

	it('skips a shown note with a different term', async () => {
		await earlierNote()
		const otherTerm = await termRowFactory.transient({ db }).create({ term: 'another topic' })
		const note = await capture({ termId: otherTerm.id })

		expect(await signalRepeat({ db, deeper }, note.id)).toEqual({
			noteId: note.id,
			earlierId: null,
			outcome: 'not_repeat',
		})
		expect(deeper).not.toHaveBeenCalled()
	})

	it.each([
		['the older card before a newer note without a card', false, 0],
		['the newer card when both notes have cards', true, 1],
	] as const)('targets %s', async (_label, newerHasCard, targetIndex) => {
		const older = await earlierNote()
		const newer = await earlierNote({ createdAt: new Date(shownAt.getTime() + 1) })
		const cards = explanationRowFactory.transient({ db })
		await cards.create({ noteId: older.id })

		if (newerHasCard) {
			await cards.create({ noteId: newer.id })
		}

		const repeat = await capture()

		await signalRepeat({ db, deeper }, repeat.id)

		expect(deeper.mock.calls).toEqual([[[older, newer][targetIndex].id]])
	})

	it.each(['no_card', 'deepest', 'pending'] as const)(
		'returns and logs the %s result',
		async (outcome) => {
			const earlier = await earlierNote()
			const repeat = await capture()
			deeper.mockResolvedValue(outcome)

			const signal = { noteId: repeat.id, earlierId: earlier.id, outcome }
			expect(await signalRepeat({ db, deeper }, repeat.id)).toEqual(signal)
			expect(deeper.mock.calls).toEqual([[earlier.id]])
			expect(info.mock.calls).toEqual([['Signalled a repeat', signal]])
		},
	)

	it('logs only IDs and the outcome when both notes are private', async () => {
		const earlier = await earlierNote({ isPrivate: true })
		await explanationRowFactory.transient({ db }).create({ noteId: earlier.id })
		const repeat = await capture({ isPrivate: true })
		const signal = { noteId: repeat.id, earlierId: earlier.id, outcome: 'queued' } as const

		expect(await signalRepeat({ db, deeper }, repeat.id)).toEqual(signal)
		expect(info.mock.calls).toEqual([['Signalled a repeat', signal]])
		expect(warn).not.toHaveBeenCalled()
	})

	it('returns a failure with no earlier ID when the query fails', async () => {
		const note = await capture()
		sqlite.close()

		const ids = { noteId: note.id, earlierId: null }
		expect(await signalRepeat({ db, deeper }, note.id)).toEqual({ ...ids, outcome: 'failed' })
		expect(warn.mock.calls).toEqual([['Could not queue the next level for a repeat', ids]])
		expect(deeper).not.toHaveBeenCalled()
	})

	it.each([
		[
			'throws',
			() => {
				throw new Error('Enqueue failed')
			},
		],
		[
			'rejects',
			async () => {
				throw new Error('Enqueue failed')
			},
		],
	] as const)('returns a failure and logs only IDs when enqueueing %s', async (_label, fail) => {
		const earlier = await earlierNote()
		const repeat = await capture()
		deeper.mockImplementation(fail)

		const ids = { noteId: repeat.id, earlierId: earlier.id }
		expect(await signalRepeat({ db, deeper }, repeat.id)).toEqual({ ...ids, outcome: 'failed' })
		expect(warn.mock.calls).toEqual([['Could not queue the next level for a repeat', ids]])
		expect(info).not.toHaveBeenCalled()
	})
})
