// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { $, Glob } from 'bun'
import { afterEach, beforeEach, describe, expect, it, mock, setSystemTime, spyOn } from 'bun:test'
import { join } from 'node:path'
import { faker } from '@faker-js/faker'
import { noteRowFactory } from '#tests/factories/notes'
import { sendThroughMiddleware, signedInInstance } from '#tests/setup/auth'
import { createTestDb } from '#tests/setup/db'

import { abortActiveExport } from '#/instance-data'
import { config } from '#/server/config'
import * as instance from '#/server/db/instance'
import { log } from '#/server/log'

import { GET, HEAD } from './export'

const publicOrigin = 'http://127.0.0.1:4321'

const url = `${publicOrigin}/api/export`

const configuredDataDir = config.dataDir

describe('/api/export', () => {
	let store: Awaited<ReturnType<typeof createTestDb>>
	let browser: ReturnType<typeof signedInInstance>
	let dataDir: string

	beforeEach(async () => {
		setSystemTime(new Date('2026-12-04T00:20:00Z'))
		const created = await $`mktemp -d /tmp/stockpot-PUB-6-route.XXXXXXXX`.text()

		dataDir = created.trim()
		Object.assign(config, { dataDir })
		store = await createTestDb()
		spyOn(instance, 'instanceDb').mockResolvedValue(store.db)
		browser = signedInInstance(store.db, publicOrigin)
	})

	afterEach(async () => {
		await abortActiveExport()
		store.sqlite.close()
		mock.restore()
		Object.assign(config, { dataDir: configuredDataDir })
		setSystemTime()
		await $`rm -rf ${dataDir}`.quiet()
	})

	async function ownerRequest(method: 'GET' | 'HEAD' = 'GET') {
		const request = new Request(url, { method })

		return sendThroughMiddleware(
			{ auth: browser.auth, publicOrigin },
			{ request, cookies: browser.session },
			method === 'HEAD' ? HEAD : GET,
		)
	}

	it('answers 401 without a session', async () => {
		const response = await sendThroughMiddleware(
			{ auth: browser.auth, publicOrigin },
			{ request: new Request(url) },
			GET,
		)

		expect([response.status, await response.json()]).toMatchObject([
			401,
			{ error: { code: 'unauthorized' } },
		])
	})

	it('answers 403 for a valid device token', async () => {
		const device = browser.auth.devices.create(faker.word.noun())

		const request = new Request(url, { headers: { authorization: `Bearer ${device.token}` } })

		const response = await sendThroughMiddleware(
			{ auth: browser.auth, publicOrigin },
			{ request },
			GET,
		)

		expect([response.status, await response.json()]).toMatchObject([
			403,
			{ error: { code: 'session_required' } },
		])
	})

	it('downloads parseable JSON for a web session using a UTC name and no-store', async () => {
		const note = await noteRowFactory.transient({ db: store.db }).create()
		const response = await ownerRequest()

		expect([response.status, Object.fromEntries(response.headers)]).toMatchObject([
			200,
			{
				'content-type': 'application/json; charset=utf-8',
				'content-disposition': 'attachment; filename="stockpot-export-2026-12-04.json"',
				'cache-control': 'no-store',
			},
		])
		expect(await response.json()).toMatchObject({
			format: 'stockpot-export',
			version: 1,
			exportedAt: '2026-12-04T00:20:00.000Z',
			tables: { notes: [{ id: note.id, text: note.text }] },
		})
	})

	it('refuses a concurrent export until the first body stops', async () => {
		const firstRequest = ownerRequest()
		const secondRequest = ownerRequest()
		const [first, second] = await Promise.all([firstRequest, secondRequest])
		const conflict = first.status === 409 ? first : second
		const open = first.status === 200 ? first : second

		expect([open.status, conflict.status, await conflict.json()]).toMatchObject([
			200,
			409,
			{ error: { code: 'export_running' } },
		])
		await open.body?.cancel()
		const next = await ownerRequest()

		expect(next.status).toBe(200)
		await next.body?.cancel()
	})

	it('returns HEAD without taking the export slot', async () => {
		const head = await ownerRequest('HEAD')
		const download = await ownerRequest()

		expect([head.status, head.body, download.status]).toEqual([200, null, 200])
		await download.body?.cancel()
	})

	it('returns 503 and releases the export slot after a snapshot failure', async () => {
		const failure = spyOn(store.db, 'run').mockImplementation(() => {
			throw new Error('Snapshot failed')
		})

		const logged = spyOn(log, 'error').mockImplementation(() => {
			// The failure is expected.
		})

		const response = await ownerRequest()

		expect([response.status, await response.json()]).toMatchObject([
			503,
			{ error: { code: 'export_failed' } },
		])
		expect(logged).toHaveBeenCalledTimes(1)
		expect([...new Glob('*').scanSync({ cwd: join(dataDir, 'exports') })]).toEqual([])
		failure.mockRestore()
		const next = await ownerRequest()

		expect(next.status).toBe(200)
		await next.body?.cancel()
	})
})
