// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import type { Database } from 'bun:sqlite'
import { afterEach, beforeEach, describe, expect, it, mock, spyOn } from 'bun:test'
import { digestItemRowFactory, digestRowFactory, todayCardFactory } from '#tests/factories/digests'
import { noteRowFactory } from '#tests/factories/notes'
import { createTestDb, type TestDb } from '#tests/setup/db'

import { digestItems } from '#/server/db/schema/digests'
import { HttpError } from '#/server/http'
import { log } from '#/server/log'

import { todayActions, type TodayItem } from '../shared/today'
import { actOnItem, undoItem, type NoteEffects } from './actions'

const now = new Date('2026-11-19T08:30:00Z')

describe('actOnItem', () => {
	let db: TestDb
	let sqlite: Database
	let digestId: number
	let noteId: number
	let apply: ReturnType<typeof mock<NoteEffects['apply']>>
	let reverse: ReturnType<typeof mock<NoteEffects['reverse']>>

	beforeEach(async () => {
		;({ db, sqlite } = await createTestDb())
		;({ id: digestId } = await digestRowFactory.transient({ db }).create())
		;({ id: noteId } = await noteRowFactory.transient({ db }).create())
		await digestItemRowFactory.transient({ db }).create({ digestId, noteId, position: 0 })
		apply = mock(async (_, action) => ({ deeperLevel: action === 'deeper' ? 2 : null }))
		reverse = mock<NoteEffects['reverse']>().mockResolvedValue()
	})

	afterEach(() => {
		mock.restore()
		sqlite.close()
	})

	function row() {
		return db.select().from(digestItems).get()
	}

	function deps() {
		const card = { ...todayCardFactory.build({ noteId }), reason: null }

		return {
			db,
			effects: { apply, reverse },
			readItem(): TodayItem {
				const action = row()?.action ?? null

				return {
					position: 0,
					card,
					action,
					actedBy: action === null ? null : 'today',
					deeperLevel: action === 'deeper' ? 2 : null,
					isDeleted: false,
				}
			},
		}
	}

	it.each(todayActions)(
		'claims %s once and gives concurrent duplicates the same answer',
		async (action) => {
			const effect = Promise.withResolvers<{ deeperLevel: 2 | null }>()
			apply.mockReturnValue(effect.promise)

			const input = { digestId, noteId, action, now }
			const bound = deps()
			const first = actOnItem(bound, input)
			const second = actOnItem(bound, input)

			effect.resolve({ deeperLevel: action === 'deeper' ? 2 : null })
			const [left, right] = await Promise.all([first, second])

			expect(left).toMatchObject({ kind: 'ok', item: { action, actedBy: 'today' } })
			expect(right).toEqual(left)
			expect(row()).toMatchObject({ action, actedAt: now })
			expect(apply.mock.calls).toEqual([[noteId, action]])
		},
	)

	it('reports a missing item and rejects an action competing with the stored one', async () => {
		const bound = deps()
		await actOnItem(bound, { digestId, noteId, action: 'kept', now })

		const missing = await actOnItem(bound, {
			digestId,
			noteId: noteId + 1,
			action: 'dismissed',
			now,
		})

		const conflict = await actOnItem(bound, { digestId, noteId, action: 'dismissed', now })

		expect([missing, conflict]).toEqual([{ kind: 'missing' }, { kind: 'conflict' }])
		expect(apply.mock.calls).toEqual([[noteId, 'kept']])
	})

	it.each([
		[404, 'not_found', 'missing'],
		[409, 'status_conflict', 'conflict'],
	] as const)('releases the claim after a %i and returns %s', async (status, code, kind) => {
		apply.mockRejectedValue(new HttpError(status, { code, message: 'Effect failed.' }))

		expect(await actOnItem(deps(), { digestId, noteId, action: 'kept', now })).toEqual({ kind })
		expect(row()).toMatchObject({ action: null, actedAt: null })
	})

	it('releases the claim and passes through a jobs-unavailable response', async () => {
		const failure = new HttpError(503, { code: 'jobs_unavailable', message: 'Effect failed.' })
		apply.mockRejectedValue(failure)

		const [result] = await Promise.allSettled([
			actOnItem(deps(), { digestId, noteId, action: 'deeper', now }),
		])

		expect(result).toEqual({ status: 'rejected', reason: failure })
		expect(row()).toMatchObject({ action: null, actedAt: null })
	})

	it('logs only identifiers and the action if releasing the claim fails', async () => {
		const warn = spyOn(log, 'warn').mockImplementation(() => {
			// Keep the expected warning out of the test log.
		})

		sqlite.run(`create trigger block_release before update on digest_items
			when new.action is null begin select raise(abort, 'private contents'); end`)
		apply.mockRejectedValue(new HttpError(404, { code: 'not_found', message: 'Effect failed.' }))

		expect(await actOnItem(deps(), { digestId, noteId, action: 'dismissed', now })).toEqual({
			kind: 'missing',
		})
		expect(warn.mock.calls).toEqual([
			['Could not release a digest action', { digestId, noteId, action: 'dismissed' }],
		])
	})

	it('settles an effect before an Undo from another tab can reverse it', async () => {
		const started = Promise.withResolvers<null>()
		const finish = Promise.withResolvers<{ deeperLevel: null }>()
		apply.mockImplementation(async () => {
			started.resolve(null)

			return finish.promise
		})

		const bound = deps()
		const first = actOnItem(bound, { digestId, noteId, action: 'kept', now })
		await started.promise
		const undo = undoItem(bound, { digestId, noteId, expected: 'kept' })
		const snapshot = row()

		finish.resolve({ deeperLevel: null })
		const answers = await Promise.all([first, undo])

		expect(snapshot).toMatchObject({ action: 'kept' })
		expect(answers).toMatchObject([
			{ kind: 'ok', item: { action: 'kept' } },
			{ kind: 'ok', item: { action: null } },
		])
		expect(reverse.mock.calls).toEqual([[noteId, 'kept']])
	})
})
