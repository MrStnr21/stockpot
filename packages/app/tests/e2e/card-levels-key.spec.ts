// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { which } from 'bun'
import { faker } from '@faker-js/faker'
import { expect, test, type Page } from '@playwright/test'

import { ownerServer, routeToAgentCommand } from './owner-server'
import { seedCards } from './seed-cards'

const { origin, startServer, createOwner } = ownerServer(18)

const password = faker.internet.password({ length: 16 })

const command = `${which('bun') ?? 'bun'} '${import.meta.dirname}/fake-agent.ts' --signed-out`

/** Opens a card on its own page once its island has hydrated. */
async function openCard(page: Page, id: number | undefined) {
	await page.goto(`${origin}/notes/${id}`)
	await expect(page.locator('astro-island[client="load"]:not([ssr])')).toHaveCount(3)
}

test.describe('an agent command that is not signed in', () => {
	let ids: Map<string, number>
	let stopServer: (() => Promise<void>) | null = null

	test.beforeEach(async ({ page }) => {
		const server = await startServer(test.info().config.configFile ?? '', {
			STOCKPOT_AGENT_COMMAND: command,
		})

		stopServer = server.stop
		await createOwner(page, server.code, password)
		routeToAgentCommand(server.dataDir)
		ids = seedCards(server.dataDir)
	})

	test.afterEach(async () => {
		await stopServer?.()
	})

	test('explains why Practice was not written and links to Engine settings', async ({ page }) => {
		const id = ids.get('17')

		await page.setViewportSize({ width: 390, height: 844 })
		await openCard(page, id)
		await page.getByRole('button', { name: 'More', exact: true }).click()
		await page.getByRole('button', { name: 'Deeper', exact: true }).click()
		await expect(page.getByRole('heading', { name: 'Practice comes tonight' })).toBeVisible()

		const queued = page.waitForResponse(
			(response) =>
				response.url() === `${origin}/api/notes/${id}/deeper` &&
				response.request().method() === 'POST',
		)

		await page.getByRole('button', { name: 'Research now', exact: true }).click()
		const response = await queued

		expect(response.status()).toBe(202)
		await expect(page.getByRole('heading', { name: 'Couldn’t write this level' })).toBeVisible({
			timeout: 15_000,
		})
		await expect(
			page.getByText(
				'The agent command isn’t signed in. Sign in to it on the server, then try again.',
				{
					exact: true,
				},
			),
		).toBeVisible()
		await page.getByRole('link', { name: 'Engine settings', exact: true }).click()
		await expect(page).toHaveURL(`${origin}/settings/engines`)
		await expect(page.locator('article[data-engine="agent-command"]')).toContainText(
			'Not signed in',
		)
	})
})
