// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { faker } from '@faker-js/faker'
import { expect, test, type Page } from '@playwright/test'

import { ownerServer } from './owner-server'
import { seedCards } from './seed-cards'
import { drawer } from './sidebar'

const { origin, startServer, createOwner } = ownerServer(24)

const password = faker.internet.password({ length: 16 })

async function open(page: Page, path: string) {
	await page.goto(`${origin}${path}`)
	await expect(page.locator('astro-island[client="load"]:not([ssr])')).toHaveCount(3)
}

test.describe('sidebar as a drawer', () => {
	let ids: Map<string, number>
	let stopServer: (() => Promise<void>) | null = null

	test.beforeEach(async ({ page }) => {
		const server = await startServer(test.info().config.configFile ?? '')

		stopServer = server.stop
		await createOwner(page, server.code, password)
		ids = seedCards(server.dataDir)
	})

	test.afterEach(async () => {
		await stopServer?.()
	})

	test('keeps the open card, the search and the way back at 390 px', async ({ page }) => {
		await page.setViewportSize({ width: 390, height: 844 })

		const cardPath = `/notes/${ids.get('03')}`

		await open(page, cardPath)

		const menu = page.getByRole('button', { name: 'Open menu' })
		const search = drawer(page).getByRole('searchbox')

		await menu.click()
		await expect(drawer(page).getByRole('link', { name: 'Ollama' })).toHaveAttribute(
			'aria-current',
			'true',
		)
		await expect(page.getByRole('main')).toHaveAttribute('inert')
		await expect(drawer(page).getByRole('button', { name: 'Close' })).toBeFocused()

		await page.goBack()
		await expect(drawer(page)).toHaveCount(0)
		await expect(page).toHaveURL(`${origin}${cardPath}`)
		await expect(menu).toBeFocused()

		await menu.click()
		await search.fill('idempotency')
		await expect(drawer(page).getByRole('listitem')).toHaveCount(1)
		await drawer(page).getByRole('button', { name: 'Close' }).click()
		await menu.click()
		await expect(search).toHaveValue('idempotency')

		await drawer(page).getByRole('link', { name: 'Idempotency' }).click()
		await expect(page.getByRole('heading', { level: 1 })).toHaveText('Idempotency')
		await expect(page).toHaveURL(`${origin}/notes/${ids.get('04')}?q=idempotency`)

		await page.goBack()
		await expect(page.getByRole('heading', { level: 1 })).toHaveText('Ollama')
	})

	test('finds the search again on the way back from a card opened in the drawer at 390 px', async ({
		page,
	}) => {
		await page.setViewportSize({ width: 390, height: 844 })
		await open(page, `/notes/${ids.get('03')}`)
		await page.getByRole('button', { name: 'Open menu' }).click()
		await drawer(page).getByRole('searchbox').fill('idempotency')
		await expect(drawer(page).getByRole('listitem')).toHaveCount(1)
		await drawer(page).getByRole('link', { name: 'Idempotency' }).click()
		await expect(page.getByRole('heading', { level: 1 })).toHaveText('Idempotency')

		await page.goBack()

		await expect(page.getByRole('heading', { level: 1 })).toHaveText('Ollama')
		await expect(page).toHaveURL(`${origin}/notes/${ids.get('03')}?q=idempotency`)
		await expect(drawer(page)).toHaveCount(0)
	})

	test('opens another card in place at 768 px', async ({ page }) => {
		await page.setViewportSize({ width: 768, height: 1024 })
		await open(page, `/notes?note=${ids.get('03')}`)
		await page.getByRole('button', { name: 'Open menu' }).click()
		await drawer(page).getByRole('link', { name: 'Idempotency' }).click()

		await expect(drawer(page)).toHaveCount(0)
		await expect(page.getByRole('main').getByRole('heading', { level: 2 })).toHaveText(
			'Idempotency',
		)
		await expect(page).toHaveURL(`${origin}/notes?note=${ids.get('04')}`)
		await expect(page.getByRole('main')).not.toHaveAttribute('inert')
	})
})
