// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { $, file, Glob } from 'bun'
import { Database } from 'bun:sqlite'
import { afterEach, beforeEach, describe, expect, it, jest, mock, spyOn } from 'bun:test'
import { join } from 'node:path'
import { faker } from '@faker-js/faker'
import { noteRowFactory } from '#tests/factories/notes'
import { sendThroughMiddleware, setUpInstance } from '#tests/setup/auth'
import { nextRequestCookies, type TestCookieJar } from '#tests/setup/cookies'
import { migrationsFolder } from '#tests/setup/db'
import { jobRows } from '#tests/setup/jobs'
import { is, SQL } from 'drizzle-orm'
import { SQLiteDialect } from 'drizzle-orm/sqlite-core'

import { abortActiveExport } from '#/instance-data'
import * as instanceRunner from '#/instance-runner'
import * as authModule from '#/server/auth'
import { config } from '#/server/config'
import { openDatabase } from '#/server/db/client'
import * as instance from '#/server/db/instance'
import { owner } from '#/server/db/schema/auth'
import { notes } from '#/server/db/schema/notes'
import { healthResponse } from '#/server/health'
import { route, type RouteContext } from '#/server/http'
import { currentRunner, startRunner, stopRunner } from '#/server/jobs/runner'
import type { JobContext, JobDefinition, Runner } from '#/server/jobs/types'
import { log } from '#/server/log'
import { requestGate } from '#/server/owner-data/gate'
import { dataFiles } from '#/server/owner-data/inventory'
import type { ResolverContext } from '#/server/policy'

import { POST } from './erase'
import { GET as download } from './export'

const publicOrigin = 'http://127.0.0.1:4321'

const sessionCheck = route.session<RouteContext>(() => new Response(null, { status: 204 }))

type EraseHeaders = Record<string, string>

async function expectError(response: Response, status: number, code: string) {
	expect(response.status).toBe(status)
	expect(await response.json()).toMatchObject({ error: { code } })
}

describe('POST /api/erase', () => {
	let store: Awaited<ReturnType<typeof openDatabase>>
	const configuredDataDir = config.dataDir
	let dataDir: string
	let dbPath: string
	let auth: authModule.Auth
	let password: string
	let cookies: TestCookieJar
	let handlers: JobDefinition<{ noteId: number }>[]

	beforeEach(async () => {
		const created = await $`mktemp -d /tmp/stockpot-PUB-6-erase-route.XXXXXXXX`.text()
		dataDir = created.trim()
		dbPath = join(dataDir, 'stockpot.db')
		Object.assign(config, { dataDir })
		store = await openDatabase({ path: dbPath, migrationsFolder })
		spyOn(instance, 'instanceDb').mockResolvedValue(store.db)
		handlers = []
		spyOn(instanceRunner, 'startInstanceRunner').mockImplementation(async (options) =>
			startRunner({ db: store.db, jobs: handlers, retryStart: options?.retryStart ?? false }),
		)
		spyOn(log, 'error').mockImplementation(mock<() => void>())
		spyOn(log, 'warn').mockImplementation(mock<() => void>())

		;({ auth, password, session: cookies } = await setUpInstance(store.db, publicOrigin))
		spyOn(authModule, 'instanceAuth').mockResolvedValue(auth)

		await noteRowFactory.transient({ db: store.db }).create()
	})

	afterEach(async () => {
		await abortActiveExport()
		await stopRunner()
		requestGate.open()
		jest.useRealTimers()
		mock.restore()
		store.sqlite.close()
		Object.assign(config, { dataDir: configuredDataDir })
		await $`rm -rf ${dataDir}`.quiet()
	})

	async function send(
		request: Request,
		handler: (context: RouteContext & ResolverContext) => Promise<Response>,
		jar = nextRequestCookies(cookies),
	) {
		return sendThroughMiddleware(
			{ auth, publicOrigin, gate: requestGate },
			{ request, cookies: jar },
			handler,
		)
	}

	async function erase(body?: { password?: string }, headers?: EraseHeaders, jar?: TestCookieJar) {
		const request = new Request(`${publicOrigin}/api/erase`, {
			method: 'POST',
			headers: { 'content-type': 'application/json', origin: publicOrigin, ...headers },
			body: JSON.stringify(body ?? { password }),
		})

		return send(request, POST, jar)
	}

	function savedData() {
		return [store.db.select().from(owner).all().length, store.db.select().from(notes).all().length]
	}

	async function checkSession() {
		return send(new Request(`${publicOrigin}/api/session-check`), sessionCheck)
	}

	async function probeHealth() {
		return send(new Request(`${publicOrigin}/healthz`), async () =>
			healthResponse({
				db: instance.instanceDb,
				runner: () => currentRunner()?.health(),
				configuredEngines: () => [],
			}),
		)
	}

	it('refuses a wrong password, a cookie without a password, and a cross-site POST', async () => {
		const wrong = await erase({ password: faker.internet.password({ length: 16 }) })
		const missing = await erase({})
		const crossSite = await erase(undefined, { origin: 'https://other.example' })

		await expectError(wrong, 403, 'wrong_password')
		expect([missing.status, crossSite.status, savedData()]).toEqual([400, 403, [1, 1]])
	})

	it('refuses a valid device token', async () => {
		const device = auth.devices.create(faker.word.noun())
		const response = await erase(undefined, { authorization: `Bearer ${device.token}` })

		await expectError(response, 403, 'session_required')
		expect(savedData()).toEqual([1, 1])
	})

	it('shares sign-in backoff and reports Retry-After without deleting data', async () => {
		jest.useFakeTimers()
		const wrong = faker.internet.password({ length: 16 })
		await auth.signIn(nextRequestCookies(cookies), wrong)
		await auth.signIn(nextRequestCookies(cookies), wrong)
		await auth.signIn(nextRequestCookies(cookies), wrong)
		const response = await erase()

		await expectError(response, 429, 'throttled')
		expect([response.headers.get('retry-after'), savedData()]).toEqual(['1', [1, 1]])
	})

	it('returns 409 when a running request blocks the gate, then admits requests again', async () => {
		jest.useFakeTimers()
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
		const blocked = await checkSession()
		const probe = await probeHealth()
		await expectError(blocked, 503, 'erasing')
		expect([blocked.headers.get('retry-after'), probe.status]).toEqual(['5', 200])

		jest.advanceTimersByTime(15_000)
		const response = await pending
		inFlight?.()
		const session = await checkSession()

		await expectError(response, 409, 'busy')
		expect([savedData(), session.status]).toEqual([[1, 1], 204])
	})

	it('rolls back earlier deletes when a later delete throws and restarts the runner', async () => {
		await instanceRunner.startInstanceRunner()
		store.sqlite.run(`CREATE TEMP TRIGGER fail_erase BEFORE DELETE ON owner
			BEGIN SELECT RAISE(ABORT, 'database write refused'); END`)
		const response = await erase()
		const session = await checkSession()

		await expectError(response, 500, 'erase_failed')
		expect([savedData(), session.status]).toEqual([[1, 1], 204])
		expect(currentRunner()?.health()).toEqual({ status: 'healthy' })
	})

	it('fails closed for a handler that ignores abort and restarts after that job finishes once', async () => {
		jest.useFakeTimers()
		const { promise: aborted, resolve: onAbort } = Promise.withResolvers<Event>()
		const { promise: released, resolve: release } = Promise.withResolvers<null>()
		const { promise: restarted, resolve: onRestart } = Promise.withResolvers<Runner>()

		const run = mock(async (_payload: { noteId: number }, { signal }: JobContext) => {
			signal.addEventListener('abort', onAbort, { once: true })

			await released
		})

		const handler = { kind: 'research', run }
		handlers = [handler]
		const runner = await instanceRunner.startInstanceRunner()
		spyOn(instanceRunner, 'startInstanceRunner').mockImplementation(async () => {
			const next = await startRunner({ db: store.db, jobs: handlers })
			onRestart(next)

			return next
		})
		runner.enqueue(handler, { noteId: 1 })
		jest.advanceTimersByTime(0)

		try {
			const pending = erase()
			await aborted
			jest.advanceTimersByTime(10_000)
			const response = await pending
			const probe = await probeHealth()

			await expectError(response, 409, 'busy')
			expect([savedData(), currentRunner()]).toEqual([[1, 1], undefined])
			expect(await probe.json()).toMatchObject({ runner: 'failing' })
			const session = await checkSession()
			expect(session.status).toBe(204)
			expect(jobRows(store.db)).toMatchObject([{ status: 'running', attempts: 1 }])
		} finally {
			release(null)
			await restarted
		}

		jest.advanceTimersByTime(0)
		await currentRunner()?.idle()
		expect(run).toHaveBeenCalledTimes(1)
		expect(jobRows(store.db)).toMatchObject([{ status: 'done', attempts: 1 }])
	})

	it('errors a half-read export, removes the snapshot and drops the web session', async () => {
		const response = await send(new Request(`${publicOrigin}/api/export`), download)
		const reader = response.body?.getReader()
		const jar = nextRequestCookies(cookies)
		const directory = join(dataDir, dataFiles.exportsDirectory)

		expect(await reader?.read()).toMatchObject({ done: false })
		expect([...new Glob('*.db').scanSync({ cwd: directory })]).toHaveLength(1)
		const result = await erase({ password }, undefined, jar)

		expect([result.status, await result.json()]).toEqual([200, { erased: true, residue: [] }])
		expect([await file(directory).exists(), savedData()]).toEqual([false, [0, 0]])
		await expect(reader?.read()).rejects.toThrow('The data export was interrupted.')
		const session = await checkSession()
		expect([session.status, jar.sent.get('stockpot_session')?.value]).toEqual([401, ''])
	})

	it('reports failed file removal and a busy WAL after commit, with the gate open and runner restarted', async () => {
		const copy = join(dataDir, dataFiles.preMigration)
		await $`mkdir ${copy}`.quiet()
		await instanceRunner.startInstanceRunner()
		store.sqlite.run('PRAGMA busy_timeout = 0')
		using reader = new Database(dbPath, { readonly: true })
		reader.run('BEGIN')
		expect(reader.query('SELECT * FROM notes').all()).toHaveLength(1)
		const response = await erase()
		const session = await checkSession()

		expect([response.status, await response.json()]).toEqual([
			200,
			{ erased: true, residue: ['files', 'wal'] },
		])
		expect([savedData(), session.status]).toEqual([[0, 0], 401])
		expect(currentRunner()?.health()).toEqual({ status: 'healthy' })
	})

	it('reports database residue when VACUUM fails after commit', async () => {
		const { db } = store
		const run = db.run.bind(db)
		const dialect = new SQLiteDialect()

		spyOn(db, 'run').mockImplementation((query) => {
			if (is(query, SQL) && dialect.sqlToQuery(query).sql === 'VACUUM') {
				throw new Error('VACUUM failed')
			}

			return run(query)
		})

		const response = await erase()

		expect(response.status).toBe(200)
		expect(await response.json()).toEqual({ erased: true, residue: ['database'] })
	})
})
