// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import type { Database } from 'bun:sqlite'
import { storedBody } from '#tests/factories/card-bodies'
import { digestItemRowFactory, digestRowFactory } from '#tests/factories/digests'
import { explanationRowFactory } from '#tests/factories/explanations'
import { noteRowFactory } from '#tests/factories/notes'

import { updateSettings } from '#/features/settings/server'
import { explanations } from '#/server/db/schema/explanations'

import { sendThroughMiddleware, signedInInstance, type RouteHandler } from './auth'
import { createTestDb, type TestDb } from './db'

const publicOrigin = 'http://127.0.0.1:4321'

export const todayAt = new Date('2026-11-19T08:30:00Z')

interface RouteInput {
	readonly method: 'GET' | 'POST' | 'DELETE'
	readonly path: string
	readonly params?: Readonly<Record<string, string | undefined>>
	readonly body?: unknown
	readonly anonymous?: boolean
	readonly locale?: string
}

export interface DigestRouteFixture {
	readonly db: TestDb
	readonly sqlite: Database
	readonly digestId: number
	readonly noteId: number
	readonly send: (route: RouteHandler, input: RouteInput) => Promise<Response>
}

export async function digestRouteFixture(): Promise<DigestRouteFixture> {
	const { db, sqlite } = await createTestDb()
	const signedIn = signedInInstance(db, publicOrigin)

	updateSettings(db, { digest: { timeZone: 'UTC', time: '08:30', limit: 7 } })

	const { id: digestId } = await digestRowFactory.transient({ db }).create({ day: '2026-11-19' })

	const { id: noteId } = await noteRowFactory
		.transient({ db })
		.create({ status: 'ready', isPrivate: true })

	db.insert(explanations)
		.values({
			...explanationRowFactory.build({
				noteId,
				format: 'vocabulary',
				isDraft: true,
				isUncertain: true,
			}),
			body: storedBody('vocabulary', 1),
			createdAt: todayAt,
		})
		.run()

	await digestItemRowFactory.transient({ db }).create({ digestId, noteId, position: 0 })

	async function send(route: RouteHandler, input: RouteInput): Promise<Response> {
		const headers = new Headers({ origin: publicOrigin })

		if (input.locale !== undefined) {
			headers.set('accept-language', input.locale)
		}

		if (input.body !== undefined) {
			headers.set('content-type', 'application/json')
		}

		const request = new Request(`${publicOrigin}/api/digest/${input.path}`, {
			method: input.method,
			headers,
			body: JSON.stringify(input.body),
		})

		return sendThroughMiddleware(
			{ auth: signedIn.auth, publicOrigin },
			{
				request,
				cookies: input.anonymous === true ? undefined : signedIn.session,
				params: input.params,
			},
			route,
		)
	}

	return { db, sqlite, digestId, noteId, send }
}
