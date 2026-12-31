// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { faker } from '@faker-js/faker'
import { expect, test, type Page } from '@playwright/test'

import { ownerServer } from './owner-server'
import { drawer, sidebar } from './sidebar'

const { origin, startServer, createOwner, signIn } = ownerServer(3)

const sourceUrl = 'https://example.com/stockpot-fork'

const password = faker.internet.password({ length: 16 })

const pages = [
	{ path: '/', heading: 'Today', current: ['Today'] },
	{ path: '/notes', heading: 'Notes', current: [] },
	{ path: '/base', heading: 'Base', current: ['Base'] },
	{ path: '/settings', heading: 'Settings', current: [] },
] as const

const routes = [...pages.map(({ path }) => path), '/add']

const widths = [
	{ width: 390, height: 844 },
	{ width: 768, height: 1024 },
	{ width: 1440, height: 900 },
] as const

/** The sidebar's links, wherever this width keeps it. */
async function openSidebar(page: Page) {
	await expect(page.locator('astro-island[client="load"][ssr]')).toHaveCount(0)

	const menu = page.getByRole('button', { name: 'Open menu' })

	if (await menu.isVisible()) {
		await menu.click()
	}

	return drawer(page).or(sidebar(page))
}

test.describe('app shell', () => {
	let stopServer: (() => Promise<void>) | null = null

	test.beforeAll(async ({ browser }) => {
		const server = await startServer(test.info().config.configFile ?? '', {
			STOCKPOT_SOURCE_URL: sourceUrl,
		})

		const page = await browser.newPage()

		stopServer = server.stop
		await createOwner(page, server.code, password)
		await page.close()
	})

	test.afterAll(async () => {
		await stopServer?.()
	})

	test.describe('signed in', () => {
		test.beforeEach(async ({ page }) => {
			await signIn(page, password)
		})

		for (const { width, height } of widths) {
			for (const { path, heading, current } of pages) {
				test(`shows one navigation on ${path} at ${width} px`, async ({ page }) => {
					await page.setViewportSize({ width, height })
					await page.goto(`${origin}${path}`)
					await expect(page.getByRole('heading', { level: 1 })).toHaveText(
						// From 768 px, /settings opens its Digest section beside the section list.
						path === '/settings' && width >= 768 ? 'Digest' : heading,
					)

					const side = await openSidebar(page)
					const navigation = side.getByRole('navigation')

					await expect(side).toHaveCount(1)
					await expect(navigation).toHaveCount(1)
					await expect(navigation.getByRole('link')).toContainText(['New note', 'Today', 'Base'])
					await expect(navigation.locator('[aria-current="page"]')).toHaveText([...current])
					await expect(side.getByRole('link', { name: 'Settings', exact: true })).toBeVisible()

					const overflow = await page.evaluate(
						() => document.documentElement.scrollWidth - document.documentElement.clientWidth,
					)

					expect(overflow).toBe(0)
				})
			}

			test(`opens the capture sheet on /add at ${width} px`, async ({ page }) => {
				await page.setViewportSize({ width, height })
				await page.goto(`${origin}/add`)

				const sheet = page.getByRole('dialog', { name: 'New note' })

				await expect(sheet).toBeVisible()
				await page.keyboard.press('Escape')
				await expect(sheet).toBeHidden()
				await expect(page.getByRole('heading', { level: 1 })).toHaveText('Add')
			})
		}

		test('keeps the page clear of the top bar at 390 px', async ({ page }) => {
			await page.setViewportSize({ width: 390, height: 844 })
			await page.goto(`${origin}/`)

			const bar = await page.getByRole('banner').boundingBox()
			const heading = await page.getByRole('heading', { level: 1 }).boundingBox()

			expect(heading?.y).toBeGreaterThan((bar?.y ?? 0) + (bar?.height ?? Number.NaN))
		})

		for (const { width, height, path } of [
			{ width: 390, height: 844, path: '/settings' },
			{ width: 1440, height: 900, path: '/settings/about' },
		]) {
			test(`links the source code from ${path} at ${width} px`, async ({ page }) => {
				await page.setViewportSize({ width, height })
				await page.goto(`${origin}${path}`)

				const link = page.getByRole('link', { name: 'Source code' })

				await expect(link).toHaveAttribute('href', sourceUrl)
				await expect(link).toBeVisible()

				const box = await link.boundingBox()

				expect(box?.height).toBeGreaterThanOrEqual(44)
			})
		}

		test('shows the offline banner only while the connection is marked offline', async ({
			page,
		}) => {
			await page.goto(`${origin}/`)

			const banner = page.getByRole('status')

			await expect(banner).toBeHidden()
			await page.evaluate(() => {
				document.documentElement.dataset.connection = 'offline'
			})
			await expect(banner).toBeVisible()
			await expect(banner).toContainText('Server out of reach.')
			await expect(banner).toContainText('Reading works; the actions wait until it is back.')
		})
	})

	test.describe('with a Russian browser', () => {
		test.use({ locale: 'ru-RU', viewport: { width: 390, height: 844 } })

		// Sign-in speaks Russian too, so the shared English helper cannot fill it.
		test.beforeEach(async ({ page }) => {
			await page.goto(`${origin}/signin`)
			await page.getByLabel('Пароль').fill(password)
			await page.getByRole('button', { name: 'Войти' }).click()
			await expect(page).toHaveURL(`${origin}/`)
		})

		test('speaks Russian', async ({ page }) => {
			await page.goto(`${origin}/`)

			await expect(page.locator('html')).toHaveAttribute('lang', 'ru')
			await page.getByRole('button', { name: 'Открыть меню' }).click()
			await expect(page.getByRole('navigation').getByRole('link')).toContainText([
				'Новая заметка',
				'Сегодня',
				'База',
			])
		})
	})

	test.describe('signed out', () => {
		for (const path of routes) {
			test(`sends ${path} to sign-in`, async ({ page }) => {
				await page.goto(`${origin}${path}`)

				await expect(page).toHaveURL(`${origin}/signin`)
			})
		}
	})
})
