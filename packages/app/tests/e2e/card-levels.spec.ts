// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { faker } from '@faker-js/faker'
import { expect, test, type Page } from '@playwright/test'

import { ownerServer } from './owner-server'
import { seedCards } from './seed-cards'

const { origin, startServer, createOwner } = ownerServer(17)

const password = faker.internet.password({ length: 16 })

/** Opens a card on its own page once its island has hydrated. */
async function openCard(page: Page, id: number | undefined) {
	await page.goto(`${origin}/notes/${id}`)
	await expect(page.locator('astro-island[client="load"]:not([ssr])')).toHaveCount(3)
}

async function expectFailedPractice(page: Page, id: number | undefined) {
	await expect(page.getByRole('heading', { name: 'Practice comes tonight' })).toBeVisible()

	const queued = page.waitForResponse(
		(response) =>
			response.url() === `${origin}/api/notes/${id}/deeper` &&
			response.request().method() === 'POST',
	)

	await page.getByRole('button', { name: 'Research now', exact: true }).click()
	const queuedResponse = await queued

	expect(queuedResponse.status()).toBe(202)
	await expect(page.getByRole('heading', { name: 'Couldn’t write this level' })).toBeVisible({
		timeout: 15_000,
	})
	await expect(
		page.getByText('No engine is set up to write it. Add one in Engine settings, then try again.', {
			exact: true,
		}),
	).toBeVisible()
	await page.getByRole('link', { name: 'Engine settings', exact: true }).click()
	await expect(page).toHaveURL(`${origin}/settings/engines`)
}

test.describe('deeper levels of a word', () => {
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

	test('asks for Practice from More, then explains its failure and links to Engine settings', async ({
		page,
	}) => {
		await page.setViewportSize({ width: 390, height: 844 })
		await openCard(page, ids.get('17'))
		await expect(page.getByRole('heading', { name: 'Practice' })).toHaveCount(0)
		await page.getByRole('button', { name: 'More', exact: true }).click()
		await page.getByRole('button', { name: 'Deeper', exact: true }).click()
		await expectFailedPractice(page, ids.get('17'))
	})

	test('explains the failed Practice run when the level is queued for the night', async ({
		page,
	}) => {
		await page.setViewportSize({ width: 390, height: 844 })
		await openCard(page, ids.get('18'))
		await expectFailedPractice(page, ids.get('18'))
	})
})
