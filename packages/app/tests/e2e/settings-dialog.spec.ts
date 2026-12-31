// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { faker } from '@faker-js/faker'
import { expect, test, type Page } from '@playwright/test'

import { ownerServer } from './owner-server'
import { seedCards } from './seed-cards'
import { hydrated, settingsPages } from './settings-pages'
import { drawer, sidebar } from './sidebar'

const { origin, startServer, createOwner } = ownerServer(25)

const { settingsSaved } = settingsPages(origin)

const password = faker.internet.password({ length: 16 })

function settings(page: Page) {
	return page.getByRole('dialog', { name: 'Settings', exact: true })
}

/** Counts the documents the tab loads from now on. */
function countLoads(page: Page) {
	const loads: string[] = []

	page.on('load', () => {
		loads.push(page.url())
	})

	return loads
}

test.describe('settings dialog', () => {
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

	test('opens over a card, saves, switches sections and returns to it at 1440 px', async ({
		page,
	}) => {
		const cardUrl = `${origin}/notes?note=${ids.get('03')}`

		await page.setViewportSize({ width: 1440, height: 900 })
		await page.goto(cardUrl)
		await hydrated(page)

		const loads = countLoads(page)
		const opener = sidebar(page).getByRole('link', { name: 'Settings', exact: true })

		await opener.click()
		await expect(page).toHaveURL(`${origin}/settings`)
		await expect(settings(page).getByRole('link', { name: 'Digest' })).toBeFocused()
		await hydrated(page)

		const saved = settingsSaved(page)

		await settings(page).getByRole('button', { name: 'More cards' }).click()
		// The stepper waits for the taps to pause; leaving the section sends its save at once.
		await settings(page).getByRole('link', { name: 'Engines' }).click()

		const answer = await saved

		expect(answer.ok()).toBe(true)
		await expect(page).toHaveURL(`${origin}/settings/engines`)
		await expect(settings(page).getByRole('link', { name: 'Engines' })).toBeFocused()

		await page.keyboard.press('Shift+Tab')
		await expect(settings(page).getByRole('link', { name: 'Categories' })).toBeFocused()
		await page.keyboard.press('Escape')

		await expect(settings(page)).toHaveCount(0)
		await expect(page).toHaveURL(cardUrl)
		await expect(opener).toBeFocused()
		await expect(page.getByRole('main').getByRole('heading', { level: 2 })).toHaveText('Ollama')
		expect(loads).toEqual([])
	})

	test('asks before it drops a draft, and goes back page by page at 390 px', async ({ page }) => {
		const cardUrl = `${origin}/notes/${ids.get('03')}`

		await page.setViewportSize({ width: 390, height: 844 })
		await page.goto(cardUrl)
		await hydrated(page)
		await page.getByRole('button', { name: 'Open menu' }).click()
		await drawer(page).getByRole('link', { name: 'Settings', exact: true }).click()
		await settings(page).getByRole('link', { name: 'Categories' }).click()
		await expect(page).toHaveURL(`${origin}/settings/categories`)
		await settings(page).getByRole('link', { name: 'New', exact: true }).click()
		await expect(page).toHaveURL(`${origin}/settings/categories/new`)
		await hydrated(page)
		await settings(page).getByLabel('Name').fill('Cooking')
		await settings(page).getByRole('link', { name: 'Close settings' }).click()

		const question = page.getByRole('alertdialog', { name: 'Leave without saving?' })

		await question.getByRole('button', { name: 'Stay' }).click()
		await expect(settings(page).getByLabel('Name')).toHaveValue('Cooking')
		await page.keyboard.press('Escape')
		await expect(question).toBeVisible()

		// The question goes with the draft it was about.
		await page.goBack()
		await expect(question).toBeHidden()
		await expect(settings(page).getByRole('heading', { level: 1 })).toHaveText('Categories')
		await page.goBack()
		await expect(page).toHaveURL(`${origin}/settings`)
		await page.goBack()

		await expect(settings(page)).toHaveCount(0)
		await expect(page).toHaveURL(cardUrl)
		await expect(page.getByRole('heading', { level: 1 })).toHaveText('Ollama')
	})

	test('returns to the card after a reload, and to Today from a direct link', async ({ page }) => {
		const cardUrl = `${origin}/notes?note=${ids.get('03')}`

		await page.goto(cardUrl)
		await hydrated(page)
		await sidebar(page).getByRole('link', { name: 'Settings', exact: true }).click()
		await settings(page).getByRole('link', { name: 'About' }).click()
		await expect(page).toHaveURL(`${origin}/settings/about`)
		await page.reload()
		await hydrated(page)
		await expect(settings(page).getByRole('heading', { level: 1 })).toHaveText('About')
		await settings(page).getByRole('link', { name: 'Close settings' }).click()

		await expect(page).toHaveURL(cardUrl)
		await expect(page.getByRole('main').getByRole('heading', { level: 2 })).toHaveText('Ollama')
		await expect(settings(page)).toHaveCount(0)

		await page.goto(`${origin}/settings/devices`)
		await hydrated(page)
		await page.keyboard.press('Escape')
		await expect(page).toHaveURL(`${origin}/`)
	})
})
