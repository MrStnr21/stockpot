// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { file } from 'bun'
import { faker } from '@faker-js/faker'
import { expect, test, type Page } from '@playwright/test'

import { ownerServer } from './owner-server'
import { sidebar } from './sidebar'

const { origin, startServer, createOwner, signIn } = ownerServer(15)

async function capture(page: Page, text: string) {
	await page.goto(`${origin}/notes`)
	await expect(page.locator('astro-island[client="load"]:not([ssr])')).toHaveCount(2)
	await expect(page.locator('astro-island[client="idle"]:not([ssr])')).toHaveCount(1)
	await page.getByRole('navigation').getByRole('link', { name: 'New note' }).click()
	const sheet = page.getByRole('dialog', { name: 'New note' })

	await sheet.getByRole('textbox', { name: 'Word, term or idea' }).fill(text)
	await sheet.getByRole('button', { name: 'Technology', exact: true }).click()
	await sheet.getByRole('button', { name: 'Save', exact: true }).click()
	await expect(sidebar(page).getByRole('link', { name: text })).toBeVisible()
}

async function hasPagesCache(page: Page) {
	return page.evaluate(async () => caches.has('pages'))
}

async function exportNote(page: Page, text: string) {
	const key = faker.string.alphanumeric(36)

	const settings = await page.request.patch(`${origin}/api/settings`, {
		headers: { origin },
		data: { engines: { 'openai-compatible': { apiKey: key } } },
	})

	expect(settings.ok()).toBe(true)
	expect(await settings.text()).toContain('"apiKey":"set"')
	await page.goto(`${origin}/settings`)
	await expect.poll(async () => hasPagesCache(page)).toBe(true)

	const downloading = page.waitForEvent('download')

	await page.getByRole('link', { name: 'Export data' }).click()
	const download = await downloading
	const document = await file(await download.path()).text()

	expect(download.suggestedFilename()).toMatch(/^stockpot-export-\d{4}-\d{2}-\d{2}\.json$/u)
	expect(JSON.parse(document)).toMatchObject({
		format: 'stockpot-export',
		version: 1,
		tables: { notes: [{ text }] },
	})
	expect(document).not.toContain(key)
}

async function deleteEverything(page: Page, password: string) {
	await page
		.locator('astro-island:not([ssr])')
		.getByRole('button', { name: 'Delete everything' })
		.click()
	const dialog = page.getByRole('alertdialog', { name: 'Delete everything' })
	const field = dialog.getByLabel('Password')
	const confirm = dialog.getByRole('button', { name: 'Delete everything' })

	await field.fill(faker.internet.password({ length: 16 }))
	await confirm.click()
	await expect(dialog.getByRole('alert')).toHaveText(
		'Nothing was deleted. The password is incorrect.',
	)
	await field.fill(password)
	await confirm.click()
	await expect(page).toHaveURL(`${origin}/setup`)
	await expect.poll(async () => hasPagesCache(page)).toBe(false)
}

test.describe('data management', () => {
	test.use({ viewport: { width: 390, height: 844 } })

	let stopServer: (() => Promise<void>) | undefined

	test.afterEach(async () => {
		await stopServer?.()
	})

	test('exports a note, deletes the instance and captures a note after setup', async ({
		browser,
		page,
	}) => {
		const server = await startServer(test.info().config.configFile ?? '')
		stopServer = server.stop
		const password = faker.internet.password({ length: 16 })
		const beforeErase = faker.lorem.words(3)
		const afterErase = faker.lorem.words(3)

		await createOwner(page, server.code, password)
		await capture(page, beforeErase)
		await exportNote(page, beforeErase)
		const otherPage = await browser.newPage()

		try {
			await signIn(otherPage, password)
			await expect.poll(async () => hasPagesCache(otherPage)).toBe(true)
			await deleteEverything(page, password)

			const status = await otherPage.evaluate(async () => {
				const response = await fetch('/api/notes')

				return response.status
			})

			expect(status).toBe(401)
			await otherPage.goto(`${origin}/notes`)
			await expect(otherPage).toHaveURL(`${origin}/setup`)
			await expect.poll(async () => hasPagesCache(otherPage)).toBe(false)

			await expect.poll(server.setupCodes).toHaveLength(2)
			await createOwner(page, server.setupCodes()[1] ?? '', faker.internet.password({ length: 16 }))
			await capture(page, afterErase)
			await expect(sidebar(page).getByRole('link', { name: beforeErase })).toHaveCount(0)
		} finally {
			await otherPage.close()
		}
	})
})
