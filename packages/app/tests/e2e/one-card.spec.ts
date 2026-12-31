// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { which } from 'bun'
import { Database } from 'bun:sqlite'
import { faker } from '@faker-js/faker'
import { expect, test, type Page } from '@playwright/test'

import { ownerServer, routeToAgentCommand } from './owner-server'
import { sidebar } from './sidebar'

const { origin, startServer, createOwner } = ownerServer(22)

const password = faker.internet.password({ length: 16 })

/* Replays a stored answer, so a real capture and a real job end in a card without a model. */
const command = `${which('bun') ?? 'bun'} '${import.meta.dirname}/fake-agent.ts' --replay`

const term = 'Write-ahead logging'

const sections = [
	'In short',
	'How it works',
	'Example',
	'In code',
	'Where you will meet it',
	'Trade-offs',
	'Current options',
	'How to use it',
	'Sources',
]

async function capture(page: Page, button: string) {
	await page.goto(`${origin}/notes`)
	await expect(page.locator('astro-island[client="idle"]:not([ssr])')).toHaveCount(1)
	await page.keyboard.press('n')

	const sheet = page.getByRole('dialog', { name: 'New note' })

	await sheet.getByRole('textbox', { name: 'Word, term or idea' }).fill(term)
	await expect(sheet.getByRole('button', { name: button, exact: true })).toBeEnabled()

	return sheet
}

/** Marks every note as shown, as the morning digest would. */
function showNotes(dataDir: string) {
	const db = new Database(`${dataDir}/stockpot.db`)

	try {
		db.run('PRAGMA busy_timeout = 5000')
		db.run('UPDATE notes SET first_shown_at = ?1', [Date.now() - 60_000])
	} finally {
		db.close()
	}
}

test.describe('one card per note', () => {
	let dataDir: string
	let stopServer: (() => Promise<void>) | null = null

	test.beforeEach(async ({ page }) => {
		const server = await startServer(test.info().config.configFile ?? '', {
			STOCKPOT_AGENT_COMMAND: command,
		})

		;({ dataDir, stop: stopServer } = server)
		await createOwner(page, server.code, password)
		routeToAgentCommand(dataDir)
	})

	test.afterEach(async () => {
		await stopServer?.()
	})

	for (const width of [390, 1440]) {
		test(`goes from a capture to one whole answer, marked read, at ${width} px`, async ({
			page,
		}) => {
			await page.setViewportSize({ width, height: 844 })

			const sheet = await capture(page, 'Research now')

			await sheet.getByRole('button', { name: 'Research now', exact: true }).click()
			await expect(page.getByText(`Researching ${term}`)).toBeVisible()
			await sidebar(page).getByRole('link', { name: term }).click()

			const headings = page.getByRole('heading', { level: 4 })

			await expect(headings).toHaveText(sections, { timeout: 20_000 })
			await expect(page.getByRole('tablist')).toHaveCount(0)
			await expect(page.getByRole('toolbar').getByRole('button')).toHaveText([
				'Got it',
				'Keep',
				'Delete',
			])

			await page.getByRole('button', { name: 'Got it' }).click()
			await expect(page.getByRole('button', { name: 'Got it' })).toBeDisabled()
			await page.reload()
			await expect(page.getByRole('button', { name: 'Got it' })).toBeDisabled()
			await expect(headings).toHaveText(sections)
		})
	}

	test('offers a new card, not a deeper one, when the term is captured again', async ({ page }) => {
		const first = await capture(page, 'Research now')

		await first.getByRole('button', { name: 'Research now', exact: true }).click()
		await sidebar(page).getByRole('link', { name: term }).click()
		await expect(page.getByRole('heading', { level: 4 })).toHaveText(sections, { timeout: 20_000 })
		showNotes(dataDir)

		const again = await capture(page, 'Save as repeat')

		await expect(again.getByRole('button', { name: 'Deeper now' })).toHaveCount(0)
		await expect(again.getByRole('button', { name: 'Research now', exact: true })).toBeEnabled()
		await expect(again.getByText('First in tomorrow’s digest', { exact: true })).toBeVisible()
		await again.getByRole('button', { name: 'Save as repeat' }).click()
		await expect(page.getByText(`Saved: ${term}`)).toBeVisible()
		await expect(sidebar(page).getByRole('link', { name: term })).toHaveCount(2)
	})
})
