// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import type { Database } from 'bun:sqlite'
import { afterEach, beforeEach, describe, expect, it, mock } from 'bun:test'
import { digestItemRowFactory, digestRowFactory, todayCardFactory } from '#tests/factories/digests'
import { noteRowFactory } from '#tests/factories/notes'
import { createTestDb, type TestDb } from '#tests/setup/db'

import { digestItems } from '#/server/db/schema/digests'
import { HttpError } from '#/server/http'

import type { TodayAction, TodayItem } from '../shared/today'
import { undoItem, type NoteEffects } from './actions'

const actedAt = new Date('2026-11-19T08:30:00Z')

describe('undoItem', () => {
	let db: TestDb
	let sqlite: Database
	let digestId: number
	let noteId: number
	let reverse: ReturnType<typeof mock<NoteEffects['reverse']>>

	beforeEach(async () => {
		;({ db, sqlite } = await createTestDb())
		;({ id: digestId } = await digestRowFactory.transient({ db }).create())
		;({ id: noteId } = await noteRowFactory.transient({ db }).create())
		reverse = mock<NoteEffects['reverse']>().mockResolvedValue()
	})

	afterEach(() => {
		mock.restore()
		sqlite.close()
	})

	async function setup(action: TodayAction | null) {
		return digestItemRowFactory.transient({ db }).create({
			digestId,
			noteId,
			action,
			actedAt: action === null ? null : actedAt,
			position: 0,
		})
	}

	function row() {
		return db.select().from(digestItems).get()
	}

	function deps(elsewhere: TodayAction | null = null) {
		const card = { ...todayCardFactory.build({ noteId }), reason: null }

		return {
			db,
			effects: { apply: async () => ({ deeperLevel: null }), reverse },
			readItem(): TodayItem {
				const action = row()?.action ?? null

				return {
					position: 0,
					card,
					action: action ?? elsewhere,
					actedBy: action === null ? null : 'today',
					deeperLevel: null,
					isDeleted: false,
				}
			},
		}
	}

	it.each(['understood', 'kept', 'dismissed'] as const)(
		'reverses %s once even with two concurrent Undos',
		async (action) => {
			await setup(action)
			const bound = deps()
			const input = { digestId, noteId, expected: action }
			const [first, second] = await Promise.all([undoItem(bound, input), undoItem(bound, input)])

			expect(first).toMatchObject({ kind: 'ok', item: { action: null } })
			expect(second).toEqual(first)
			expect(reverse.mock.calls).toEqual([[noteId, action]])
			expect(row()).toMatchObject({ action: null, actedAt: null })
		},
	)

	it('clears deeper without a reverse effect', async () => {
		await setup('deeper')

		expect(await undoItem(deps(), { digestId, noteId, expected: 'deeper' })).toMatchObject({
			kind: 'ok',
			item: { action: null },
		})
		expect(reverse).not.toHaveBeenCalled()
		expect(row()).toMatchObject({ action: null, actedAt: null })
	})

	it('returns the unchanged item when the note effect came from elsewhere', async () => {
		await setup(null)

		expect(await undoItem(deps('kept'), { digestId, noteId, expected: 'dismissed' })).toMatchObject(
			{
				kind: 'ok',
				item: { action: 'kept' },
			},
		)
		expect(reverse).not.toHaveBeenCalled()
	})

	it('reverses whatever is stored when Undo names no action', async () => {
		await setup('kept')

		expect(await undoItem(deps(), { digestId, noteId })).toMatchObject({
			kind: 'ok',
			item: { action: null },
		})
		expect(reverse.mock.calls).toEqual([[noteId, 'kept']])
	})

	it('reports a missing item', async () => {
		expect(await undoItem(deps(), { digestId, noteId, expected: 'kept' })).toEqual({
			kind: 'missing',
		})
		expect(reverse).not.toHaveBeenCalled()
	})

	it('preserves a different action and its time when Undo names a stale action', async () => {
		await setup('kept')

		expect(await undoItem(deps(), { digestId, noteId, expected: 'understood' })).toEqual({
			kind: 'conflict',
		})
		expect(row()).toMatchObject({ action: 'kept', actedAt })
		expect(reverse).not.toHaveBeenCalled()
	})

	it.each(['kept', 'understood', 'dismissed'] as const)(
		'keeps the %s claim cleared when the note to reverse is missing',
		async (action) => {
			await setup(action)
			reverse.mockRejectedValue(new HttpError(404, { code: 'not_found', message: 'Missing note.' }))
			const bound = { ...deps(), readItem: () => null }
			const input = { digestId, noteId, expected: action }

			expect(await undoItem(bound, input)).toEqual({ kind: 'missing' })
			expect(row()).toMatchObject({ action: null, actedAt: null })
			expect(await undoItem(bound, input)).toEqual({ kind: 'missing' })
			expect(reverse.mock.calls).toEqual([[noteId, action]])
		},
	)

	it('restores the original action and time if reversal fails', async () => {
		await setup('understood')
		reverse.mockRejectedValue(
			new HttpError(409, { code: 'status_conflict', message: 'Effect failed.' }),
		)

		expect(await undoItem(deps(), { digestId, noteId, expected: 'understood' })).toEqual({
			kind: 'conflict',
		})
		expect(row()).toMatchObject({ action: 'understood', actedAt })
	})
})
