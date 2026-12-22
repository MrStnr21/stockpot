// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { $ } from 'bun'
import { afterEach, beforeEach, describe, expect, it, mock, spyOn } from 'bun:test'
import { join } from 'node:path'
import { noteRowFactory } from '#tests/factories/notes'
import { sendThroughMiddleware, setUpInstance } from '#tests/setup/auth'
import { nextRequestCookies, type TestCookieJar } from '#tests/setup/cookies'
import { migrationsFolder } from '#tests/setup/db'

import { createInstanceEraser } from '#/instance-data'
import * as instanceRunner from '#/instance-runner'
import * as authModule from '#/server/auth'
import { config } from '#/server/config'
import { openDatabase } from '#/server/db/client'
import * as instance from '#/server/db/instance'
import { owner } from '#/server/db/schema/auth'
import { notes } from '#/server/db/schema/notes'
import { route, type RouteContext } from '#/server/http'
import { currentRunner, startRunner, stopRunner } from '#/server/jobs/runner'
import { log } from '#/server/log'
import { erasePending } from '#/server/owner-data/erase'
import * as erasure from '#/server/owner-data/erasure'
import { requestGate } from '#/server/owner-data/gate'
import type { ResolverContext } from '#/server/policy'

const publicOrigin = 'http://127.0.0.1:4321'

const sessionCheck = route.session<RouteContext>(() => new Response(null, { status: 204 }))

async function expectError(response: Response, status: number, code: string) {
	expect(response.status).toBe(status)
	expect(await response.json()).toMatchObject({ error: { code } })
}

describe('POST /api/erase while the server stops', () => {
	let store: Awaited<ReturnType<typeof openDatabase>>
	const configuredDataDir = config.dataDir
	let dataDir: string
	let auth: authModule.Auth
	let password: string
	let cookies: TestCookieJar
	let eraser: ReturnType<typeof createInstanceEraser>

	beforeEach(async () => {
		const created = await $`mktemp -d /tmp/stockpot-PUB-6-erase-stop.XXXXXXXX`.text()
		dataDir = created.trim()
		Object.assign(config, { dataDir })
		store = await openDatabase({ path: join(dataDir, 'stockpot.db'), migrationsFolder })
		spyOn(instance, 'instanceDb').mockResolvedValue(store.db)
		spyOn(instanceRunner, 'startInstanceRunner').mockImplementation(async (options) =>
			startRunner({ db: store.db, retryStart: options?.retryStart ?? false }),
		)
		spyOn(log, 'error').mockImplementation(mock<() => void>())
		spyOn(log, 'warn').mockImplementation(mock<() => void>())

		;({ auth, password, session: cookies } = await setUpInstance(store.db, publicOrigin))
		spyOn(authModule, 'instanceAuth').mockResolvedValue(auth)
		await noteRowFactory.transient({ db: store.db }).create()
		eraser = createInstanceEraser()
	})

	afterEach(async () => {
		await stopRunner()
		requestGate.open()
		mock.restore()
		store.sqlite.close()
		Object.assign(config, { dataDir: configuredDataDir })
		await $`rm -rf ${dataDir}`.quiet()
	})

	async function send(
		request: Request,
		handler: (context: RouteContext & ResolverContext) => Promise<Response>,
	) {
		return sendThroughMiddleware(
			{ auth, publicOrigin, gate: requestGate },
			{ request, cookies: nextRequestCookies(cookies) },
			handler,
		)
	}

	async function erase() {
		const request = new Request(`${publicOrigin}/api/erase`, {
			method: 'POST',
			headers: { origin: publicOrigin },
		})

		return send(
			request,
			route.session<RouteContext & ResolverContext>(async (context) =>
				eraser.eraseInstance(context, password),
			),
		)
	}

	function saved() {
		return {
			owner: store.db.select().from(owner).all().length,
			notes: store.db.select().from(notes).all().length,
			marker: store.sqlite.query('PRAGMA user_version').get(),
		}
	}

	const untouched = { owner: 1, notes: 1, marker: { user_version: 0 } }

	it('refuses an erase once the stop began', async () => {
		await eraser.settleErase()
		const response = await erase()

		await expectError(response, 503, 'stopping')
		expect(saved()).toEqual(untouched)
	})

	it('refuses an erase whose gate was still waiting when the stop began', async () => {
		const inFlight = requestGate.enter()
		const { promise: closing, resolve: notify } = Promise.withResolvers<null>()
		const { close } = requestGate
		spyOn(requestGate, 'close').mockImplementation(async (options) => {
			const wait = close(options)
			notify(null)

			return wait
		})

		const pending = erase()
		await closing
		const settled = eraser.settleErase()
		inFlight?.()
		const response = await pending
		await settled
		const session = await send(new Request(`${publicOrigin}/api/session-check`), sessionCheck)

		await expectError(response, 503, 'stopping')
		expect([saved(), session.status]).toEqual([untouched, 204])
	})

	it('refuses at the last check before the delete and leaves the runner stopped', async () => {
		await instanceRunner.startInstanceRunner()
		spyOn(instance, 'instanceDb').mockImplementation(async () => {
			eraser.settleErase().catch(() => null)

			return store.db
		})

		const response = await erase()

		await expectError(response, 503, 'stopping')
		expect([saved(), currentRunner()]).toEqual([untouched, undefined])
	})

	it('leaves the marker for the next start when the removals could not be flushed', async () => {
		// The copies can still be removed, but the directory cannot be opened to flush it.
		await $`chmod 300 ${dataDir}`.quiet()
		const response = await erase()
		await $`chmod 700 ${dataDir}`.quiet()

		expect([response.status, await response.json()]).toEqual([
			200,
			{ erased: true, residue: ['files'] },
		])
		expect(saved()).toEqual({ owner: 0, notes: 0, marker: { user_version: erasePending } })
	})

	it('waits for an erase past its delete to clear the marker and answer', async () => {
		await instanceRunner.startInstanceRunner()
		const { markErased } = erasure
		let settled: Promise<unknown> | undefined
		spyOn(erasure, 'markErased').mockImplementation((db, now) => {
			settled = eraser.settleErase().then(saved)
			markErased(db, now)
		})

		const response = await erase()

		expect(await settled).toEqual({ owner: 0, notes: 0, marker: { user_version: 0 } })
		expect([response.status, await response.json(), currentRunner()]).toEqual([
			200,
			{ erased: true, residue: [] },
			undefined,
		])
	})
})
