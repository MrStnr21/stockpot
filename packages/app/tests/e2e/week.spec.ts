// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { faker } from '@faker-js/faker'
import { expect, test } from '@playwright/test'

import { ownerServer } from './owner-server'
import { seedToday } from './seed-today'

const { origin, startServer, createOwner } = ownerServer(13)

const password = faker.internet.password({ length: 16 })

test.describe('weekly summary', () => {
	let stopServer: (() => Promise<void>) | null = null

	test.beforeEach(async ({ page }) => {
		const server = await startServer(test.info().config.configFile ?? '')

		stopServer = server.stop
		await createOwner(page, server.code, password)
		seedToday(server.dataDir)
	})

	test.afterEach(async () => {
		await stopServer?.()
	})

	test('shows the four stats and how they were counted', async ({ page }) => {
		await page.goto(`${origin}/week`)

		const main = page.getByRole('main')

		await expect(main.locator('dt > span:first-child')).toHaveText([
			'Added',
			'Read',
			'Kept',
			'Archived unread',
		])
		await expect(main.getByText('Counted on your server. No engine was used.')).toBeVisible()
	})

	test('uses the current week for a malformed date', async ({ page }) => {
		await page.goto(`${origin}/week`)

		const header = page.getByRole('main').locator('header')

		await expect(header.getByRole('heading')).toHaveText(/^Week \d+$/u)

		const currentWeek = (await header.textContent()) ?? ''
		const response = await page.goto(`${origin}/week?day=garbage`)

		expect(response?.status()).toBe(200)
		await expect(header).toHaveText(currentWeek)
		expect(await response?.text()).not.toContain('garbage')
	})
})
