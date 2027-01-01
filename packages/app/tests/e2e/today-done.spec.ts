// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { faker } from '@faker-js/faker'
import { expect, test, type Page } from '@playwright/test'

import { ownerServer } from './owner-server'
import { openedAt, seedToday, storedState } from './seed-today'
import { attach, card, loaded, saved } from './today-page'

const { origin, startServer, createOwner } = ownerServer(30)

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

	await page.goto(`${origin}/`)
	await loaded(page)
	await expect.poll(() => openedAt(dataDir, digestId)).not.toBeNull()
	await saved(page, 'POST', async () =>
		card(page, 'Bun').getByRole('button', { name: 'Got it' }).click(),
	)
	await card(page, 'blue-green deployment').focus()
	await saved(page, 'POST', async () => page.keyboard.press('Delete'))
}

test.describe('Done today', () => {
	let dataDir: string
	let stopServer: (() => Promise<void>) | null = null

	test.beforeEach(async ({ page }) => {
		const server = await startServer(test.info().config.configFile ?? '')

		;({ stop: stopServer, dataDir } = server)
		await createOwner(page, server.code, faker.internet.password({ length: 16 }))
	})

	test.afterEach(async () => {
		await stopServer?.()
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

		// Deleted from its own page, the note keeps its Got it row, which must not lead to a 404.
		await link.click()
		await page.getByRole('button', { name: 'More' }).click()
		await page.getByRole('button', { name: 'Delete' }).click()
		await page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click()
		await expect(page.getByRole('heading', { name: 'Note deleted' })).toBeVisible()
		await page.goBack()
		await expect(doneRow(page, 'Bun').getByText('Got it', { exact: true })).toBeVisible()
		await expect(link).toHaveCount(0)
	})
})
