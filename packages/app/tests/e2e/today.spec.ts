// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { faker } from '@faker-js/faker'
import { expect, test, type BrowserContext, type Locator, type Page } from '@playwright/test'

import { ownerServer } from './owner-server'
import { openedAt, seedToday, storedState } from './seed-today'

const { origin, startServer, createOwner } = ownerServer(12)

const password = faker.internet.password({ length: 16 })

const sizes = [
	{ width: 390, height: 844 },
	{ width: 768, height: 1024 },
	{ width: 1440, height: 900 },
] as const

function card(page: Page, name: string) {
	return page.getByRole('article', { name, exact: true })
}

async function loaded(page: Page) {
	await expect(page.locator('astro-island[client="load"]:not([ssr])')).toHaveCount(3)
}

async function gotoToday(page: Page) {
	await page.goto(`${origin}/`)
	await loaded(page)
}

async function drag(page: Page, surface: Locator, dx: number) {
	const title = surface.getByRole('heading', { level: 3 })

	await title.scrollIntoViewIfNeeded()

	const box = await title.boundingBox()

	if (box === null) {
		throw new Error('The card has no visible swipe surface')
	}

	const x = box.x + box.width / 2
	const y = box.y + box.height / 2

	await page.mouse.move(x, y)
	await page.mouse.down()
	await page.mouse.move(x + dx, y, { steps: 8 })
}

async function saved(page: Page, method: 'POST' | 'DELETE', input: () => Promise<void>) {
	const reply = page.waitForResponse(
		(response) => response.url().includes('/items/') && response.request().method() === method,
	)

	await input()

	const response = await reply

	expect(response.status()).toBe(200)
}

function doneRow(page: Page, name: string) {
	return page
		.getByRole('main')
		.getByRole('listitem')
		.filter({ has: page.getByRole('button', { name: `Undo ${name}` }) })
}

/** Opens Bun's done row with `open`, then goes back, and checks that neither step wrote anything. */
async function rereadBun(page: Page, dataDir: string, open: () => Promise<void>) {
	const before = storedState(dataDir)

	await open()
	await expect(page).toHaveURL(/\/notes\/\d+$/u)
	await expect(page.getByRole('main').getByRole('heading', { level: 1, name: 'Bun' })).toBeVisible()
	await loaded(page)
	await page.goBack()
	await expect(page).toHaveURL(`${origin}/`)
	await expect(page.getByRole('progressbar', { name: '2 of 3 read' })).toBeVisible()
	await expect(doneRow(page, 'Bun').getByText('Got it', { exact: true })).toBeVisible()
	expect(storedState(dataDir)).toEqual(before)
}

/** Got it on Bun and Delete on blue-green deployment: one done row with a card, one without. */
async function finishTwo(page: Page, dataDir: string) {
	const digestId = seedToday(dataDir)

	await gotoToday(page)
	await expect.poll(() => openedAt(dataDir, digestId)).not.toBeNull()
	await saved(page, 'POST', async () =>
		card(page, 'Bun').getByRole('button', { name: 'Got it' }).click(),
	)
	await card(page, 'blue-green deployment').focus()
	await saved(page, 'POST', async () => page.keyboard.press('Delete'))
}

async function attach(page: Page, name: string) {
	await test.info().attach(name, {
		body: await page.screenshot({ fullPage: true }),
		contentType: 'image/png',
	})
}

async function attachSizes(page: Page, scheme: string, state: string) {
	for (const size of sizes) {
		// oxlint-disable-next-line no-await-in-loop -- Each frame is captured after resizing the same page.
		await page.setViewportSize(size)
		// oxlint-disable-next-line no-await-in-loop -- Keep the fixed navigation at the top of the frame.
		await page.evaluate(() => {
			globalThis.scrollTo(0, 0)
		})
		// oxlint-disable-next-line no-await-in-loop -- Each frame is captured at its own width.
		await attach(page, `${size.width}-${scheme}-${state}`)
	}
}

async function keepByKeyboard(page: Page, deployment: Locator, idempotency: Locator) {
	await deployment.focus()
	await page.keyboard.press('ArrowDown')
	await expect(idempotency).toBeFocused()
	await page.keyboard.press('ArrowUp')
	await expect(deployment).toBeFocused()
	await saved(page, 'POST', async () => page.keyboard.press('s'))
	await expect(page.getByRole('progressbar', { name: '2 of 3 read' })).toBeVisible()
	await expect(idempotency).toBeFocused()
}

async function checkOffline(page: Page, context: BrowserContext, scheme: string) {
	await page.setViewportSize({ width: 390, height: 844 })
	await context.setOffline(true)
	await expect(page.getByRole('button', { name: 'Undo Bun' })).toBeDisabled()
	await expect(card(page, 'Kafka').getByRole('button', { name: 'Got it' })).toBeDisabled()
	await expect(page.getByRole('button', { name: 'Read them now' })).toBeDisabled()
	await attach(page, `390-${scheme}-offline`)
	await context.setOffline(false)
}

async function captureBoards(
	{ page, context, dataDir }: { page: Page; context: BrowserContext; dataDir: string },
	scheme: 'light' | 'dark',
) {
	await page.emulateMedia({ colorScheme: scheme })
	await page.setViewportSize({ width: 390, height: 844 })
	await expect(page.getByRole('heading', { name: 'Nothing to read today' })).toBeVisible()
	await expect(page.getByText(/tomorrow at \d\d:\d\d/u)).toBeVisible()
	await attach(page, `390-${scheme}-empty`)

	seedToday(dataDir, 7, 4)
	await gotoToday(page)
	const bun = card(page, 'Bun')

	await expect(page.getByRole('progressbar', { name: '0 of 7 read' })).toBeVisible()
	// Only a word has another level to ask for; every other card is one whole answer.
	await expect(page.getByRole('button', { name: 'Deeper' })).toHaveCount(1)
	await attachSizes(page, scheme, 'morning')

	await page.setViewportSize({ width: 390, height: 844 })
	await drag(page, bun, 107)
	await attach(page, `390-${scheme}-swipe`)
	await page.mouse.up()
	await saved(page, 'POST', async () => bun.getByRole('button', { name: 'Got it' }).click())
	await saved(page, 'POST', async () =>
		card(page, 'blue-green deployment').getByRole('button', { name: 'Keep' }).click(),
	)
	await saved(page, 'POST', async () =>
		card(page, 'serendipity').getByRole('button', { name: 'Deeper' }).click(),
	)
	await gotoToday(page)
	await expect(page.getByRole('progressbar', { name: '3 of 7 read' })).toBeVisible()
	await expect(page.getByText('Level 2 tonight', { exact: true })).toBeVisible()
	await attachSizes(page, scheme, 'in-progress')

	await checkOffline(page, context, scheme)

	for (const name of ['Kafka', 'Idempotency', 'Ollama', 'SABR']) {
		// oxlint-disable-next-line no-await-in-loop -- Persist each card in reading order.
		await saved(page, 'POST', async () =>
			card(page, name).getByRole('button', { name: 'Got it' }).click(),
		)
	}

	await gotoToday(page)
	await expect(page.getByRole('heading', { name: 'All read' })).toBeVisible()
	await attachSizes(page, scheme, 'all-read')
}

test.describe('Today digest', () => {
	let dataDir: string
	let stopServer: (() => Promise<void>) | null = null

	test.beforeEach(async ({ page }) => {
		const server = await startServer(test.info().config.configFile ?? '')

		;({ stop: stopServer, dataDir } = server)
		await createOwner(page, server.code, password)
	})

	test.afterEach(async () => {
		await stopServer?.()
	})

	test('persists actions by tap, keyboard and swipe, then undoes and extends the digest', async ({
		page,
	}) => {
		const digestId = seedToday(dataDir)

		await page.setViewportSize({ width: 390, height: 844 })
		const response = await page.request.get(`${origin}/`)

		expect(await response.text()).toContain('0 of 3 read')
		expect(openedAt(dataDir, digestId)).toBeNull()
		await gotoToday(page)
		await expect(page.getByRole('progressbar', { name: '0 of 3 read' })).toBeVisible()
		await expect.poll(() => openedAt(dataDir, digestId)).not.toBeNull()

		const opened = openedAt(dataDir, digestId)
		const bun = card(page, 'Bun')
		const deployment = card(page, 'blue-green deployment')
		const idempotency = card(page, 'Idempotency')

		await saved(page, 'POST', async () => bun.getByRole('button', { name: 'Got it' }).click())
		await expect(page.getByRole('progressbar', { name: '1 of 3 read' })).toBeVisible()
		await expect(page.getByRole('button', { name: 'Undo Bun' })).toBeEnabled()
		await keepByKeyboard(page, deployment, idempotency)
		await drag(page, idempotency, 122)
		await saved(page, 'POST', async () => page.mouse.up())
		await expect(page.getByRole('heading', { name: 'All read' })).toBeVisible()

		await gotoToday(page)
		await expect(page.getByRole('progressbar', { name: '3 of 3 read' })).toBeVisible()
		expect(openedAt(dataDir, digestId)).toBe(opened)
		await saved(page, 'DELETE', async () => page.getByRole('button', { name: 'Undo Bun' }).click())
		await expect(bun).toBeVisible()
		await gotoToday(page)
		await expect(page.getByRole('progressbar', { name: '2 of 3 read' })).toBeVisible()

		await page.getByRole('button', { name: 'Read them now' }).click()
		await expect(page.getByRole('progressbar', { name: '2 of 5 read' })).toBeVisible()
		await expect(card(page, 'Bauhaus')).toBeVisible()
		await expect(card(page, 'Zettelkasten')).toBeVisible()
	})

	test('reveals Keep and Delete on a left swipe and only deletes on tap', async ({ page }) => {
		seedToday(dataDir)
		await page.setViewportSize({ width: 390, height: 844 })
		await gotoToday(page)

		const bun = card(page, 'Bun')
		const tray = page.locator('[data-swipe-tray]').first()

		await expect(tray).toHaveAttribute('inert', '')
		await expect(tray).toHaveAttribute('aria-hidden', 'true')
		await drag(page, bun, -85)
		await page.mouse.up()
		await expect(tray.getByRole('button', { name: 'Keep' })).toBeVisible()
		await expect(page.getByRole('progressbar', { name: '0 of 3 read' })).toBeVisible()

		await page.keyboard.press('Escape')
		await expect(tray).toHaveAttribute('inert', '')
		await drag(page, bun, -85)
		await page.mouse.up()
		await saved(page, 'POST', async () => tray.getByRole('button', { name: 'Delete' }).click())

		await gotoToday(page)
		await expect(page.getByText('Deleted', { exact: true })).toBeVisible()
		await saved(page, 'DELETE', async () => page.getByRole('button', { name: 'Undo Bun' }).click())
		await expect(bun).toBeVisible()
	})

	test.describe('on a phone', () => {
		test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })

		test('reopens a finished card from anywhere on its row, without changing it', async ({
			page,
		}) => {
			await finishTwo(page, dataDir)

			const bun = doneRow(page, 'Bun')

			// The label at the far end of the row: the tap target is the row, not only the title.
			await rereadBun(page, dataDir, async () => {
				const label = await bun.getByText('Got it', { exact: true }).boundingBox()

				await page.touchscreen.tap((label?.x ?? 0) + 5, (label?.y ?? 0) + 5)
			})
			await attach(page, '390-done-row')
			await expect(doneRow(page, 'blue-green deployment').getByRole('link')).toHaveCount(0)
			await saved(page, 'DELETE', async () => bun.getByRole('button', { name: 'Undo Bun' }).tap())
			await expect(page).toHaveURL(`${origin}/`)
			await expect(card(page, 'Bun')).toBeVisible()
		})
	})

	test('reopens a finished card by mouse and by keyboard, without changing it', async ({
		page,
	}) => {
		await page.setViewportSize({ width: 1440, height: 900 })
		await finishTwo(page, dataDir)

		const link = doneRow(page, 'Bun').getByRole('link', { name: 'Read the card: Bun' })

		await rereadBun(page, dataDir, async () => link.click())
		await rereadBun(page, dataDir, async () => {
			await link.focus()
			await page.keyboard.press('Tab')
			await expect(page.getByRole('button', { name: 'Undo Bun' })).toBeFocused()
			await page.keyboard.press('Shift+Tab')
			await expect(link).toBeFocused()
			await attach(page, '1440-done-row-focus')
			await page.keyboard.press('Enter')
		})
	})

	test('captures the Today boards in light', async ({ page, context }) => {
		await captureBoards({ page, context, dataDir }, 'light')
	})

	test('captures the Today boards in dark', async ({ page, context }) => {
		await captureBoards({ page, context, dataDir }, 'dark')
	})
})
