// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import * as v from 'valibot'

import {
	todayItemResponseSchema,
	todayViewSchema,
	type TodayAction,
	type TodayItem,
	type TodayView,
} from '../shared/today'

type TodayError = 'unauthorized' | 'missing' | 'conflict' | 'unavailable' | 'failed'

export type TodayResult<T> =
	{ readonly kind: 'ok'; readonly value: T } | { readonly kind: TodayError }

type TodayFetch = (url: string, init: RequestInit) => Promise<Response>

export interface TodayApi {
	today: (signal: AbortSignal) => Promise<TodayResult<TodayView>>
	act: (digestId: number, noteId: number, action: TodayAction) => Promise<TodayResult<TodayItem>>
	undo: (digestId: number, noteId: number, action: TodayAction) => Promise<TodayResult<TodayItem>>
	opened: (digestId: number) => Promise<TodayResult<null>>
	more: (digestId: number) => Promise<TodayResult<TodayView>>
}

const statusKinds = new Map<number, TodayError>([
	[401, 'unauthorized'],
	[404, 'missing'],
	[409, 'conflict'],
])

const jobsUnavailable = v.object({ error: v.object({ code: v.literal('jobs_unavailable') }) })

const itemAnswer = v.pipe(
	todayItemResponseSchema,
	v.transform(({ item }) => item),
)

async function request<T>(
	send: () => Promise<Response>,
	status: 200 | 204,
	schema: v.GenericSchema<unknown, T>,
): Promise<TodayResult<T>> {
	try {
		const response = await send()

		if (response.status === 503 && v.is(jobsUnavailable, await response.json())) {
			return { kind: 'unavailable' }
		}

		if (response.status !== status) {
			return { kind: statusKinds.get(response.status) ?? 'failed' }
		}

		const body: unknown = status === 204 ? null : await response.json()
		const parsed = v.safeParse(schema, body)

		return parsed.success ? { kind: 'ok', value: parsed.output } : { kind: 'failed' }
	} catch {
		return { kind: 'failed' }
	}
}

function digestPath(id: number): string {
	return `/api/digest/${id}`
}

function itemPath(digestId: number, noteId: number): string {
	return `${digestPath(digestId)}/items/${noteId}`
}

export function createTodayApi({ fetch }: { readonly fetch: TodayFetch }): TodayApi {
	return {
		today: async (signal) =>
			request(
				async () => fetch('/api/digest/today', { signal, cache: 'no-store' }),
				200,
				todayViewSchema,
			),
		act: async (digestId, noteId, action) =>
			request(
				async () =>
					fetch(itemPath(digestId, noteId), {
						method: 'POST',
						headers: { 'content-type': 'application/json' },
						body: JSON.stringify({ action }),
					}),
				200,
				itemAnswer,
			),
		undo: async (digestId, noteId, action) =>
			request(
				async () => fetch(`${itemPath(digestId, noteId)}?action=${action}`, { method: 'DELETE' }),
				200,
				itemAnswer,
			),
		opened: async (digestId) =>
			request(
				async () => fetch(`${digestPath(digestId)}/opened`, { method: 'POST' }),
				204,
				v.null(),
			),
		more: async (digestId) =>
			request(
				async () => fetch(`${digestPath(digestId)}/more`, { method: 'POST' }),
				200,
				todayViewSchema,
			),
	}
}
