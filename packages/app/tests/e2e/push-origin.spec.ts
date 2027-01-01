// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { Database } from 'bun:sqlite'
import { faker } from '@faker-js/faker'
import { expect, test, type Page } from '@playwright/test'

import { pushPayload, type PushPayload } from '#/features/push/shared/payload'

import { ownerServer } from './owner-server'

const { origin: publicOrigin, startServer, createOwner } = ownerServer(27)

// The same server at a second address: to a browser another origin, with its own worker and cookies.
const otherOrigin = publicOrigin.replace('127.0.0.1', 'localhost')

// The headless shell, the default, refuses every notification; the full browser shows them.
test.use({ channel: 'chromium' })

const password = faker.internet.password({ length: 16 })

/*
 * Chromium under test has no push service to subscribe with, so the push manager hands out a made-up
 * subscription with a real key; the page, the request it sends and the worker are the built ones.
 */
async function stubPushManager(page: Page, endpoint: string) {
	const pair = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, [
		'deriveBits',
	])

	const point = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey))

	const json = {
		endpoint,
		expirationTime: null,
		keys: {
			p256dh: point.toBase64({ alphabet: 'base64url', omitPadding: true }),
			auth: crypto
				.getRandomValues(new Uint8Array(16))
				.toBase64({ alphabet: 'base64url', omitPadding: true }),
		},
	}

	await page.addInitScript((subscription) => {
		Object.assign(PushManager.prototype, {
			getSubscription: async () => null,
			subscribe: async () => ({ ...subscription, toJSON: () => subscription }),
		})
	}, json)
}

function storedOrigin(dataDir: string, endpoint: string) {
	const db = new Database(`${dataDir}/stockpot.db`, { readonly: true })

	try {
		return db
			.query<{ origin: string | null }, [string]>(
				'SELECT origin FROM push_subscriptions WHERE endpoint = ?1',
			)
			.get(endpoint)
	} finally {
		db.close()
	}
}

/** Hands `payload` to the page's service worker as its push service would. */
async function deliverPush(page: Page, origin: string, payload: PushPayload) {
	const session = await page.context().newCDPSession(page)
	const registered = Promise.withResolvers<string>()

	session.on('ServiceWorker.workerRegistrationUpdated', ({ registrations }) => {
		const own = registrations.find(({ scopeURL }) => scopeURL === `${origin}/`)

		if (own !== undefined) {
			registered.resolve(own.registrationId)
		}
	})
	await session.send('ServiceWorker.enable')
	await session.send('ServiceWorker.deliverPushMessage', {
		origin,
		registrationId: await registered.promise,
		data: JSON.stringify(payload),
	})
	await session.detach()
}

/** The notifications on the screen, each as its title and the page it opens. */
async function shownPages(page: Page) {
	return page.evaluate(async () => {
		const registration = await navigator.serviceWorker.ready
		const notifications = await registration.getNotifications()

		return notifications.map(({ title, data }) => `${title} ${JSON.stringify(data)}`)
	})
}

test.describe('the address a notification opens', () => {
	let dataDir: string
	let stopServer: (() => Promise<void>) | null = null

	test.beforeAll(async ({ browser }) => {
		const server = await startServer(test.info().config.configFile ?? '')

		const page = await browser.newPage()

		;({ dataDir, stop: stopServer } = server)
		await createOwner(page, server.code, password)
		await page.close()
	})

	test.afterAll(async () => {
		await stopServer?.()
	})

	/** Turns notifications on at `origin`, then gets a Ready and a digest push there. */
	async function expectOwnPages(page: Page, origin: string, stored: string | null) {
		const endpoint = `https://web.push.apple.com/${crypto.randomUUID()}`

		await page.context().grantPermissions(['notifications'], { origin })
		await stubPushManager(page, endpoint)
		await page.goto(`${origin}/signin`)
		await page.getByLabel('Password').fill(password)
		await page.getByRole('button', { name: 'Sign in' }).click()
		await expect(page).toHaveURL(`${origin}/`)
		await page.goto(`${origin}/settings/app`)
		await page.getByRole('button', { name: 'Allow notifications' }).click()
		await expect(page.getByText('On this device: the digest and Ready')).toBeVisible()

		expect(storedOrigin(dataDir, endpoint)).toEqual({ origin: stored })

		const ready = { title: 'Ready: Kafka', body: '', path: '/notes/7', tag: 'ready-7' }
		const digest = { title: 'Digest: 1 note', body: '', path: '/', tag: 'digest' }

		await deliverPush(page, origin, pushPayload(ready, { origin: stored, lang: 'en' }))
		await deliverPush(page, origin, pushPayload(digest, { origin: stored, lang: 'en' }))

		await expect
			.poll(async () => shownPages(page))
			.toEqual(
				expect.arrayContaining([
					`Ready: Kafka {"navigate":"${origin}/notes/7"}`,
					`Digest: 1 note {"navigate":"${origin}/"}`,
				]),
			)
	}

	test('is the public origin for a browser that uses the app there', async ({ page }) => {
		await expectOwnPages(page, publicOrigin, publicOrigin)
	})

	test('is the other address for a browser that uses the app there', async ({ page }) => {
		await expectOwnPages(page, otherOrigin, null)
	})
})
