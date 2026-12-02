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
				}
			},
		}
	}

	it.each(['understood', 'kept', 'dismissed'] as const)(
		'reverses %s once even with two concurrent Undos',
		async (action) => {
			await setup(action)
			const bound = deps()
			const input = { digestId, noteId }
			const [first, second] = await Promise.all([undoItem(bound, input), undoItem(bound, input)])

			expect(first).toMatchObject({ kind: 'ok', item: { action: null } })
			expect(second).toEqual(first)
			expect(reverse.mock.calls).toEqual([[noteId, action]])
			expect(row()).toMatchObject({ action: null, actedAt: null })
		},
	)

	it('clears deeper without a reverse effect', async () => {
		await setup('deeper')

		expect(await undoItem(deps(), { digestId, noteId })).toMatchObject({
			kind: 'ok',
			item: { action: null },
		})
		expect(reverse).not.toHaveBeenCalled()
		expect(row()).toMatchObject({ action: null, actedAt: null })
	})

	it('returns the unchanged item when the note effect came from elsewhere', async () => {
		await setup(null)

		expect(await undoItem(deps('kept'), { digestId, noteId })).toMatchObject({
			kind: 'ok',
			item: { action: 'kept' },
		})
		expect(reverse).not.toHaveBeenCalled()
	})

	it('reports a missing item', async () => {
		expect(await undoItem(deps(), { digestId, noteId })).toEqual({ kind: 'missing' })
		expect(reverse).not.toHaveBeenCalled()
	})

	it('restores the original action and time if reversal fails', async () => {
		await setup('understood')
		reverse.mockRejectedValue(
			new HttpError(409, { code: 'status_conflict', message: 'Effect failed.' }),
		)

		expect(await undoItem(deps(), { digestId, noteId })).toEqual({ kind: 'conflict' })
		expect(row()).toMatchObject({ action: 'understood', actedAt })
	})
})
