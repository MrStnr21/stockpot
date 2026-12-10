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
	await expect(page.locator('astro-island[client="load"]:not([ssr])')).toHaveCount(1)
}

test.describe('deeper card levels', () => {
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

	test('explains the failed Hands-on level and links to Engine settings', async ({ page }) => {
		await page.setViewportSize({ width: 390, height: 844 })
		const id = ids.get('14')
		await openCard(page, id)
		await page.getByRole('tab', { name: 'Hands-on', exact: true }).click()
		await expect(page.getByRole('heading', { name: 'Hands-on isn’t written yet' })).toBeVisible()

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
			page.getByText(
				'No engine is set up to write it. Add one in Engine settings, then try again.',
				{
					exact: true,
				},
			),
		).toBeVisible()
		await page.getByRole('link', { name: 'Engine settings', exact: true }).click()
		await expect(page).toHaveURL(`${origin}/settings/engines`)
	})
})
