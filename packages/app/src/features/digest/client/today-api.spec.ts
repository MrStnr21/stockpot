// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { beforeEach, describe, expect, it, mock, type Mock } from 'bun:test'
import { todayItemFactory, todayView } from '#tests/setup/today-controller'

import { createTodayApi, type TodayApi } from './today-api'

describe('createTodayApi', () => {
	let fetch: Mock<(url: string, init: RequestInit) => Promise<Response>>
	let api: TodayApi

	beforeEach(() => {
		fetch = mock(async () => new Response(null, { status: 500 }))
		api = createTodayApi({ fetch })
	})

	it('loads Today with an abort signal and bypasses caches', async () => {
		const view = todayView([])
		const { signal } = new AbortController()

		fetch.mockResolvedValueOnce(Response.json(view))

		expect(await api.today(signal)).toEqual({ kind: 'ok', value: view })
		expect(fetch).toHaveBeenCalledWith('/api/digest/today', { signal, cache: 'no-store' })
	})

	it('uses the shown digest id and unwraps validated item responses', async () => {
		const item = todayItemFactory.build()
		const { noteId } = item.card
		fetch
			.mockResolvedValueOnce(Response.json({ item }))
			.mockResolvedValueOnce(Response.json({ item }))

		expect(await api.act(7, noteId, 'deeper')).toEqual({ kind: 'ok', value: item })
		expect(await api.undo(7, noteId, 'kept')).toEqual({ kind: 'ok', value: item })
		expect(fetch.mock.calls).toEqual([
			[
				`/api/digest/7/items/${noteId}`,
				{
					method: 'POST',
					headers: { 'content-type': 'application/json' },
					body: '{"action":"deeper"}',
				},
			],
			[`/api/digest/7/items/${noteId}?action=kept`, { method: 'DELETE' }],
		])
	})

	it('accepts the bodyless opened response and parses the view returned by more', async () => {
		const view = todayView([])
		fetch
			.mockResolvedValueOnce(new Response(null, { status: 204 }))
			.mockResolvedValueOnce(Response.json(view))

		expect(await api.opened(7)).toEqual({ kind: 'ok', value: null })
		expect(await api.more(7)).toEqual({ kind: 'ok', value: view })
		expect(fetch.mock.calls).toEqual([
			['/api/digest/7/opened', { method: 'POST' }],
			['/api/digest/7/more', { method: 'POST' }],
		])
	})

	it.each([
		[400, 'failed'],
		[401, 'unauthorized'],
		[404, 'missing'],
		[409, 'conflict'],
		[500, 'failed'],
	] as const)('maps HTTP %d to %s', async (status, kind) => {
		fetch.mockResolvedValueOnce(new Response(null, { status }))
		expect(await api.act(7, 6, 'deeper')).toEqual({ kind })
	})

	it('distinguishes a stopped job runner from a generic 503', async () => {
		fetch
			.mockResolvedValueOnce(
				Response.json({ error: { code: 'jobs_unavailable' } }, { status: 503 }),
			)
			.mockResolvedValueOnce(new Response('Gateway unavailable', { status: 503 }))

		expect(await api.act(7, 6, 'deeper')).toEqual({ kind: 'unavailable' })
		expect(await api.act(7, 6, 'deeper')).toEqual({ kind: 'failed' })
	})

	it('rejects invalid JSON, invalid shapes and unexpected success statuses', async () => {
		fetch
			.mockResolvedValueOnce(new Response('invalid'))
			.mockResolvedValueOnce(Response.json({ item: null }))
			.mockResolvedValueOnce(Response.json(null))

		expect(await api.more(7)).toEqual({ kind: 'failed' })
		expect(await api.undo(7, 6, 'kept')).toEqual({ kind: 'failed' })
		expect(await api.opened(7)).toEqual({ kind: 'failed' })
	})
})
