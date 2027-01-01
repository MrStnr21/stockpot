// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { faker } from '@faker-js/faker'
import { expect, test, type APIRequestContext, type Page } from '@playwright/test'
import * as v from 'valibot'

import { ownerServer } from './owner-server'
import { categoryIdOf, seedCards } from './seed-cards'
import { seedNotes } from './seed-notes'
import { drawer, sidebar } from './sidebar'

const { origin, startServer, createOwner } = ownerServer(16)

const password = faker.internet.password({ length: 16 })

// WebKit sends a controlled page's requests past `page.route`.
test.use({ serviceWorkers: 'block' })

const device = v.object({ token: v.string() })

/** A note text no other note's text contains. */
function noteText() {
	return `${faker.word.noun()} ${faker.string.alpha({ length: 8, casing: 'lower' })}`
}

async function open(page: Page, path: string) {
	await page.goto(`${origin}${path}`)
	await expect(page.locator('astro-island[client="load"]:not([ssr])')).toHaveCount(3)
}

/*
 * Chromium keeps every Playwright page visible and focused, so the page is told what a phone tells it
 * when another app, such as the Shortcut, covers it and goes away again.
 */
async function leaveApp(page: Page) {
	await page.evaluate(() => {
		Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' })
		document.dispatchEvent(new Event('visibilitychange'))
		globalThis.dispatchEvent(new Event('blur'))
	})
}

async function returnToApp(page: Page) {
	await page.evaluate(() => {
		Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' })
		document.dispatchEvent(new Event('visibilitychange'))
		globalThis.dispatchEvent(new Event('focus'))
		globalThis.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: false }))
	})
}

async function focusWindow(page: Page) {
	await page.evaluate(() => globalThis.dispatchEvent(new Event('focus')))
}

/** The paths of the list and counts requests the page sends from now on. */
function recordRefreshes(page: Page) {
	const sent: string[] = []

	page.on('request', (request) => {
		const { pathname } = new URL(request.url())

		if (pathname === '/api/notes' || pathname === '/api/notes/counts') {
			sent.push(pathname)
		}
	})

	return sent
}

test.describe('notes captured outside the app', () => {
	let stopServer: (() => Promise<void>) | null = null
	let dataDir: string
	let token: string

	/** Saves a note the way the iPhone Shortcut does, with a device token and no session. */
	async function captureOutside(request: APIRequestContext) {
		const text = noteText()

		const response = await request.post(`${origin}/api/shortcut`, {
			headers: { authorization: `Bearer ${token}`, cookie: '' },
			data: {
				v: 1,
				input: text,
				url: null,
				step: `save:save:${categoryIdOf(dataDir, 'technology')}`,
			},
		})

		expect(await response.json()).toMatchObject({ kind: 'done' })

		return text
	}

	test.beforeEach(async ({ page }) => {
		const server = await startServer(test.info().config.configFile ?? '')

		stopServer = server.stop
		;({ dataDir } = server)
		await createOwner(page, server.code, password)

		const created = await page.request.post(`${origin}/api/devices`, {
			headers: { origin },
			data: { name: 'iPhone Shortcut' },
		})

		;({ token } = v.parse(device, await created.json()))
	})

	test.afterEach(async () => {
		await stopServer?.()
	})

	test('shows them in the drawer after a return and on opening it at 390 px', async ({ page }) => {
		const ids = seedCards(dataDir)

		await page.setViewportSize({ width: 390, height: 844 })
		await open(page, `/notes/${ids.get('03')}`)

		const loads: string[] = []
		const sent = recordRefreshes(page)
		const menu = page.getByRole('button', { name: 'Open menu' })

		page.on('load', () => {
			loads.push(page.url())
		})

		await leaveApp(page)

		const first = await captureOutside(page.request)

		await focusWindow(page)
		await returnToApp(page)
		await expect(drawer(page)).toHaveCount(0)
		await expect(page.locator('aside').getByText(first)).toHaveCount(1)
		expect(sent.toSorted()).toEqual(['/api/notes', '/api/notes/counts'])

		const second = await captureOutside(page.request)

		await menu.click()
		await expect(drawer(page).getByRole('listitem').first()).toContainText(second)
		await expect(drawer(page).getByRole('link', { name: 'Ollama' })).toHaveAttribute(
			'aria-current',
			'true',
		)
		expect(sent).toHaveLength(4)

		await drawer(page).getByRole('button', { name: 'Close' }).click()
		await expect(page.getByRole('heading', { level: 1 })).toHaveText('Ollama')
		expect(loads).toEqual([])
	})

	test('keeps the filter, card, selection and place in the list at 1440 px', async ({ page }) => {
		seedNotes(dataDir, 1000)

		await page.setViewportSize({ width: 1440, height: 900 })
		await open(page, '/notes?status=new')

		const rows = sidebar(page).getByRole('listitem')

		await rows.nth(1).getByRole('link').click()

		const card = page.getByRole('main').getByRole('heading', { level: 2 }).first()
		const title = await card.textContent()
		const url = page.url()

		await expect(rows).toHaveCount(50)
		await page.getByRole('button', { name: 'Show more' }).scrollIntoViewIfNeeded()
		await expect(rows).toHaveCount(100)
		await page.getByRole('button', { name: 'Select', exact: true }).click()

		// Every seventh seeded note is new, so this one is on the second page.
		const row = page.getByRole('checkbox', { name: / 420\b/u })

		await row.click()

		const before = await row.boundingBox()
		const sent = recordRefreshes(page)

		await leaveApp(page)

		const captured = await captureOutside(page.request)

		await returnToApp(page)

		await expect(rows).toHaveCount(101)
		await expect(rows.first()).toContainText(captured)
		expect(await row.boundingBox()).toEqual(before)
		await expect(row).toHaveAttribute('aria-checked', 'true')
		await expect(page.getByRole('heading', { level: 1 })).toHaveText('1 selected')
		await expect(card).toHaveText(title ?? '')
		await expect(page).toHaveURL(url)
		expect(sent.toSorted()).toEqual(['/api/notes', '/api/notes/counts'])
	})

	test('keeps the place in the list when its notes moved to yesterday meanwhile', async ({
		page,
	}) => {
		const added = await Promise.all(
			Array.from({ length: 45 }, async () =>
				page.request.post(`${origin}/api/notes`, {
					headers: { origin },
					data: { text: noteText() },
				}),
			),
		)

		expect(added.every((response) => response.ok())).toBe(true)
		await page.setViewportSize({ width: 390, height: 844 })
		await open(page, '/notes')

		const row = sidebar(page).getByRole('listitem').nth(40)
		const href = await row.getByRole('link').getAttribute('href')
		const link = sidebar(page).locator(`a[href="${href}"]`)

		await link.scrollIntoViewIfNeeded()

		const before = await link.boundingBox()

		await page.clock.setSystemTime(Date.now() + 24 * 60 * 60 * 1000)

		const captured = await captureOutside(page.request)

		await focusWindow(page)

		await expect(page.getByRole('heading', { level: 2, name: 'Yesterday' })).toBeAttached()
		await expect(sidebar(page).getByText(captured)).toBeAttached()
		expect(await link.boundingBox()).toEqual(before)
	})

	test('catches up once the server answers again, without a message, at 1440 px', async ({
		context,
		page,
	}) => {
		const ids = seedCards(dataDir)

		await page.setViewportSize({ width: 1440, height: 900 })
		await open(page, `/notes?note=${ids.get('03')}`)

		const rows = sidebar(page).getByRole('listitem')
		const count = await rows.count()

		await page.route('**/api/notes', async (route) => {
			await route.fulfill({ status: 503, body: '' })
		})

		const captured = await captureOutside(page.request)
		const refused = page.waitForResponse(`${origin}/api/notes`)

		await focusWindow(page)
		await refused
		await expect(rows).toHaveCount(count)
		await expect(page.getByText('Couldn’t reach your server.')).toHaveCount(0)

		await page.unroute('**/api/notes')
		await context.setOffline(true)
		await context.setOffline(false)

		await expect(rows).toHaveCount(count + 1)
		await expect(rows.first()).toContainText(captured)
	})
})
