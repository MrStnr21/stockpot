// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { $ } from 'bun'
import { afterEach, beforeEach, describe, expect, it, jest, mock, spyOn } from 'bun:test'
import { join } from 'node:path'
import { faker } from '@faker-js/faker'
import { explanationRowFactory } from '#tests/factories/explanations'
import { engineRunRowFactory } from '#tests/factories/jobs'
import { noteRowFactory } from '#tests/factories/notes'
import suggestAnswer from '#tests/recordings/gemini/suggest.json'
import { sendThroughMiddleware } from '#tests/setup/auth'
import { createCookieJar, nextRequestCookies, type TestCookieJar } from '#tests/setup/cookies'
import { migrationsFolder } from '#tests/setup/db'
import { errorOf } from '#tests/setup/engines'
import {
	fakeGeminiFetch,
	recorded,
	recordedSuggestInput,
	type SentRequest,
} from '#tests/setup/gemini'
import { pushClient, pushRequest, stubGlobalFetch } from '#tests/setup/push'

import { saveSubscription } from '#/features/push/server/subscriptions'
import { vapidPublicKey } from '#/features/push/server/vapid'
import { readCardView } from '#/features/research/server/card-view'
import { updateSettings } from '#/features/settings/server'
import { instanceProgressBoard, instanceSuggester } from '#/instance'
import { instanceEngineTester, instanceRouter } from '#/instance-engines'
import { instancePushSender } from '#/instance-push'
import * as instanceRunner from '#/instance-runner'
import * as authModule from '#/server/auth'
import { config } from '#/server/config'
import { openDatabase } from '#/server/db/client'
import * as instance from '#/server/db/instance'
import * as gemini from '#/server/engines/gemini'
import { startRunner, stopRunner } from '#/server/jobs/runner'
import { log } from '#/server/log'
import { requestGate } from '#/server/owner-data/gate'

import { POST } from './erase'

const publicOrigin = 'http://127.0.0.1:4321'

const authorizationPattern =
	/^vapid t=(?<signed>[\w-]+\.[\w-]+)\.(?<signature>[\w-]+), k=(?<key>[\w-]+)$/u

describe('POST /api/erase process state', () => {
	let store: Awaited<ReturnType<typeof openDatabase>>
	const configuredDataDir = config.dataDir
	let dataDir: string
	let auth: authModule.Auth
	let setupCode: string
	let password: string
	let cookies: TestCookieJar

	beforeEach(async () => {
		const created = await $`mktemp -d /tmp/stockpot-PUB-6-erase-memory.XXXXXXXX`.text()
		dataDir = created.trim()
		const path = join(dataDir, 'stockpot.db')
		Object.assign(config, { dataDir })
		store = await openDatabase({ path, migrationsFolder })
		spyOn(instance, 'instanceDb').mockResolvedValue(store.db)
		spyOn(instanceRunner, 'startInstanceRunner').mockImplementation(async (options) =>
			startRunner({ db: store.db, retryStart: options?.retryStart ?? false }),
		)
		spyOn(log, 'error').mockImplementation(mock<() => void>())
		spyOn(log, 'warn').mockImplementation(mock<() => void>())

		auth = authModule.createAuth({
			db: store.db,
			publicOrigin,
			announce(message) {
				setupCode = /setup code (?<code>[0-9A-Z-]{19})/u.exec(message)?.groups?.code ?? ''
			},
		})
		password = faker.internet.password({ length: 16 })
		cookies = await setUp()
		spyOn(authModule, 'instanceAuth').mockResolvedValue(auth)

		await noteRowFactory.transient({ db: store.db }).create()
	})

	afterEach(async () => {
		await stopRunner()
		requestGate.open()
		jest.useRealTimers()
		mock.restore()
		store.sqlite.close()
		Object.assign(config, { dataDir: configuredDataDir })
		await $`rm -rf ${dataDir}`.quiet()
	})

	async function setUp() {
		auth.needsSetup()
		const jar = createCookieJar()

		expect(await auth.setUp(jar, { code: setupCode, password })).toBe('created')

		return nextRequestCookies(jar)
	}

	async function erase(expectedStatus = 200) {
		const request = new Request(`${publicOrigin}/api/erase`, {
			method: 'POST',
			headers: { 'content-type': 'application/json', origin: publicOrigin },
			body: JSON.stringify({ password }),
		})

		const result = await sendThroughMiddleware(
			{ auth, publicOrigin, gate: requestGate },
			{ request, cookies: nextRequestCookies(cookies) },
			POST,
		)

		expect(result.status).toBe(expectedStatus)
	}

	it('keeps the suggester available if the erase rolls back', async () => {
		const suggester = await instanceSuggester()

		store.sqlite.run(`CREATE TEMP TRIGGER fail_erase BEFORE DELETE ON owner
			BEGIN SELECT RAISE(ABORT, 'database write refused'); END`)
		await erase(500)

		expect(await instanceSuggester()).toBe(suggester)
	})

	it('keeps anonymous backoff while erased browsers fall back to it', async () => {
		jest.useFakeTimers()
		const wrong = faker.internet.password({ length: 16 })
		await auth.signIn(createCookieJar(), wrong)
		await auth.signIn(createCookieJar(), wrong)
		await auth.signIn(createCookieJar(), wrong)

		await erase()
		await setUp()
		expect(await auth.signIn(nextRequestCookies(cookies), password)).toEqual({
			status: 'throttled',
			retryAfter: 1,
		})
	})

	it('signs push to the same service with the new key after erase and setup', async () => {
		const pushes = stubGlobalFetch()
		spyOn(log, 'info').mockImplementation(mock<() => void>())
		const endpoint = new URL('https://fcm.googleapis.com')
		const { db } = store

		async function subscribeAndSend() {
			endpoint.pathname = `/fcm/send/${faker.string.alphanumeric(32)}`
			const browser = await pushClient(endpoint.href)
			const key = await vapidPublicKey(db)

			saveSubscription(db, browser.subscription, { locale: 'en', origin: null })
			const sender = await instancePushSender()

			expect(
				await sender.send(() => ({
					title: faker.word.noun(),
					body: faker.lorem.sentence(),
					path: '/',
					tag: 'digest',
					ttl: 60,
					urgency: 'normal',
				})),
			).toEqual({ sent: 1, failed: 0, removed: 0 })

			return key
		}

		const oldKey = await subscribeAndSend()
		expect(pushRequest(pushes).headers.get('authorization')).toEndWith(`, k=${oldKey}`)
		await erase()
		await setUp()

		const newKey = await subscribeAndSend()
		const header = pushRequest(pushes, 1).headers.get('authorization') ?? ''
		const match = authorizationPattern.exec(header)
		const { signed = '', signature = '', key } = match?.groups ?? {}

		expect(newKey).not.toBe(oldKey)
		expect(key).toBe(newKey)

		const verifying = await crypto.subtle.importKey(
			'raw',
			Uint8Array.fromBase64(newKey, { alphabet: 'base64url' }),
			{ name: 'ECDSA', namedCurve: 'P-256' },
			false,
			['verify'],
		)

		expect(
			await crypto.subtle.verify(
				{ name: 'ECDSA', hash: 'SHA-256' },
				verifying,
				Uint8Array.fromBase64(signature, { alphabet: 'base64url' }),
				new TextEncoder().encode(signed),
			),
		).toBe(true)
	})

	it('clears progress and warning deduplication for reused note and card ids', async () => {
		const { db } = store
		const cards = explanationRowFactory.transient({ db })
		const noteId = 1
		const progress = { step: 'searching', questions: 2, searched: 1, pages: 3 } as const
		const now = new Date()
		const warn = spyOn(log, 'warn').mockImplementation(mock<() => void>())

		function read() {
			return readCardView(db, instanceProgressBoard, { noteId, now })
		}

		const oldCard = await cards.create({ noteId, format: 'vocabulary', body: {} })
		instanceProgressBoard.set(noteId, progress)
		expect(read()?.research.progress).toEqual(progress)
		expect(warn).toHaveBeenCalledTimes(1)

		try {
			await erase()
			await setUp()
			const note = await noteRowFactory.transient({ db }).create()
			const card = await cards.create({ noteId: note.id, format: 'vocabulary', body: {} })

			expect([note.id, card.id]).toEqual([noteId, oldCard.id])
			expect(read()?.research.progress).toBeNull()
			expect(warn).toHaveBeenCalledTimes(2)
		} finally {
			instanceProgressBoard.clear(noteId)
		}
	})

	it('clears old engine usage and router pauses while preserving the test cooldown', async () => {
		jest.useFakeTimers()
		const { db } = store
		const sent: SentRequest[] = []
		const fetch = fakeGeminiFetch(() => recorded(suggestAnswer), sent)
		const { createGeminiEngine } = gemini
		spyOn(gemini, 'createGeminiEngine').mockImplementation((options) =>
			createGeminiEngine({ ...options, fetch }),
		)
		const oldRun = await engineRunRowFactory.transient({ db }).create({ task: 'explain' })

		function configure() {
			updateSettings(db, {
				engines: {
					gemini: {
						apiKey: faker.string.alphanumeric(39),
						models: { fast: oldRun.model },
						limits: { fast: { perMinute: null, perDay: 2 } },
					},
				},
				routing: { fallbackOrder: ['gemini'] },
			})
		}

		configure()
		const input = recordedSuggestInput()
		const suggester = await instanceSuggester()
		const tester = await instanceEngineTester()
		const oldRouter = await instanceRouter()

		expect(await tester.test('gemini')).toMatchObject({
			status: 'done',
			result: { outcome: 'rate_limited' },
		})
		expect(await errorOf(oldRouter.suggest(input))).toMatchObject({ kind: 'rate_limited' })
		expect(sent).toHaveLength(0)

		await erase()
		expect(await instanceSuggester()).not.toBe(suggester)
		await setUp()
		jest.setSystemTime(Date.now() + 100)
		configure()

		const currentTester = await instanceEngineTester()

		expect(await currentTester.test('gemini')).toMatchObject({ status: 'too_soon' })
		const router = await instanceRouter()
		expect(await router.suggest(input)).toMatchObject({ output: { categories: ['english'] } })
		expect(await router.suggest(input)).toMatchObject({ output: { categories: ['english'] } })
		expect(await errorOf(router.suggest(input))).toMatchObject({ kind: 'rate_limited' })
		expect(sent).toHaveLength(2)
	})
})
