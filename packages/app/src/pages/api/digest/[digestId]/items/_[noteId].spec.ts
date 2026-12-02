// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { afterEach, beforeEach, describe, expect, it, jest, mock, spyOn } from 'bun:test'
import { digestRouteFixture, todayAt, type DigestRouteFixture } from '#tests/setup/digest-routes'
import { eq } from 'drizzle-orm'
import * as v from 'valibot'

import { todayItemResponseSchema } from '#/features/digest/shared/today'
import * as instance from '#/server/db/instance'
import { digestItems } from '#/server/db/schema/digests'
import { notes } from '#/server/db/schema/notes'
import * as jobsRunner from '#/server/jobs/runner'

import { DELETE, POST } from './[noteId]'

describe('POST and DELETE /api/digest/:digestId/items/:noteId', () => {
	let fixture: DigestRouteFixture

	beforeEach(async () => {
		jest.useFakeTimers({ now: todayAt })
		fixture = await digestRouteFixture()
		spyOn(instance, 'instanceDb').mockResolvedValue(fixture.db)
		spyOn(jobsRunner, 'currentRunner').mockImplementation(() => {
			// The dev server has no runner.
		})
	})

	afterEach(() => {
		mock.restore()
		jest.useRealTimers()
		fixture.sqlite.close()
	})

	async function send(
		method: 'POST' | 'DELETE',
		input: {
			digestId?: number | string
			noteId?: number | string
			body?: unknown
			anonymous?: boolean
			query?: string
		} = {},
	) {
		const digestId = String(input.digestId ?? fixture.digestId)
		const noteId = String(input.noteId ?? fixture.noteId)

		return fixture.send(method === 'POST' ? POST : DELETE, {
			method,
			path: `${digestId}/items/${noteId}${input.query ?? ''}`,
			params: { digestId, noteId },
			body: input.body,
			anonymous: input.anonymous,
		})
	}

	function storedAction() {
		return fixture.db
			.select({ action: digestItems.action, actedAt: digestItems.actedAt })
			.from(digestItems)
			.get()
	}

	it.each(['POST', 'DELETE'] as const)('answers 401 for anonymous %s', async (method) => {
		const response = await send(method, { anonymous: true })

		expect(response.status).toBe(401)
		expect(storedAction()).toEqual({ action: null, actedAt: null })
	})

	it.each([
		['POST', { digestId: '01' }, 'invalid_id'],
		['DELETE', { noteId: '0' }, 'invalid_id'],
		['POST', { body: { action: 'unknown' } }, 'invalid_body'],
		['POST', { body: { action: 'kept', extra: true } }, 'invalid_body'],
		['DELETE', { query: '?action=unknown' }, 'invalid_query'],
		['DELETE', { query: '?action=kept&action=dismissed' }, 'invalid_query'],
	] as const)('answers 400 for %s with %j', async (method, input, code) => {
		const response = await send(method, input)

		expect(response.status).toBe(400)
		expect(await response.json()).toMatchObject({ error: { code } })
		expect(storedAction()).toEqual({ action: null, actedAt: null })
	})

	it('undoes without an expectation for a tab loaded before the client sent the action', async () => {
		await send('POST', { body: { action: 'kept' } })

		const undo = await send('DELETE', {})

		expect(undo.status).toBe(200)
		expect(v.parse(todayItemResponseSchema, await undo.json()).item).toMatchObject({ action: null })
	})

	it('answers 200 for a dismissal, its duplicate and an Undo, updating the soft delete', async () => {
		const first = await send('POST', { body: { action: 'dismissed' } })
		const second = await send('POST', { body: { action: 'dismissed' } })
		const note = fixture.db.select().from(notes).where(eq(notes.id, fixture.noteId)).get()

		expect([first.status, second.status]).toEqual([200, 200])
		const body = v.parse(todayItemResponseSchema, await first.json())

		expect(await second.json()).toEqual(body)
		expect(body.item).toMatchObject({ action: 'dismissed', actedBy: 'today' })
		expect(note?.deletedAt).toEqual(todayAt)

		const undo = await send('DELETE', { query: '?action=dismissed' })

		expect(undo.status).toBe(200)
		expect(v.parse(todayItemResponseSchema, await undo.json()).item).toMatchObject({
			action: null,
			actedBy: null,
		})
		expect(
			fixture.db.select().from(notes).where(eq(notes.id, fixture.noteId)).get()?.deletedAt,
		).toBeNull()
	})

	it('answers 409 for a contrary action and 404 for a missing item', async () => {
		await send('POST', { body: { action: 'kept' } })
		const conflict = await send('POST', { body: { action: 'dismissed' } })

		const missing = await send('POST', {
			noteId: fixture.noteId + 1,
			body: { action: 'dismissed' },
		})

		expect([conflict.status, missing.status]).toEqual([409, 404])
		expect(await conflict.json()).toMatchObject({ error: { code: 'already_acted' } })
		expect(storedAction()).toMatchObject({ action: 'kept' })
	})

	it('answers 409 for a valid Undo action that differs from the stored action', async () => {
		await send('POST', { body: { action: 'kept' } })
		const undo = await send('DELETE', { query: '?action=understood' })

		expect(undo.status).toBe(409)
		expect(await undo.json()).toMatchObject({ error: { code: 'already_acted' } })
		expect(storedAction()).toEqual({ action: 'kept', actedAt: todayAt })
	})

	it('releases the claim if the note was deleted or has an incompatible status', async () => {
		const { db, noteId } = fixture

		db.update(notes).set({ status: 'failed' }).where(eq(notes.id, noteId)).run()
		const conflict = await send('POST', { body: { action: 'understood' } })

		expect(conflict.status).toBe(409)
		expect(storedAction()).toEqual({ action: null, actedAt: null })

		db.update(notes).set({ deletedAt: todayAt }).where(eq(notes.id, noteId)).run()

		const missing = await send('POST', { body: { action: 'kept' } })

		expect(missing.status).toBe(404)
		expect(storedAction()).toEqual({ action: null, actedAt: null })
	})

	it('reports an unavailable job runner and releases the deeper claim', async () => {
		const response = await send('POST', { body: { action: 'deeper' } })

		expect(response.status).toBe(503)
		expect(await response.json()).toMatchObject({ error: { code: 'jobs_unavailable' } })
		expect(storedAction()).toEqual({ action: null, actedAt: null })
	})
})
