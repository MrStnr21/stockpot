// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

/* A word saved when its levels were tabs: every one of them is on the page now, in order. */
import { faker } from '@faker-js/faker'
import { expect, test, type Page } from '@playwright/test'

import { ownerServer } from './owner-server'
import { seedCards } from './seed-cards'

const { origin, startServer, createOwner } = ownerServer(28)

const password = faker.internet.password({ length: 16 })

async function openCard(page: Page, id: number | undefined) {
	await page.goto(`${origin}/notes/${id}`)
	await expect(page.locator('astro-island[client="load"]:not([ssr])')).toHaveCount(3)
}

test.describe('a word with every level', () => {
	let ids: Map<string, number>
	let stopServer: (() => Promise<void>) | null = null

	test.beforeEach(async ({ page, context }) => {
		const server = await startServer(test.info().config.configFile ?? '')

		stopServer = server.stop
		await createOwner(page, server.code, password)
		ids = seedCards(server.dataDir)
		await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin })
	})

	test.afterEach(async () => {
		await stopServer?.()
	})

	async function openWord(page: Page) {
		await openCard(page, ids.get('19'))
	}

	for (const width of [390, 1440]) {
		test(`shows every level of a word on one page, and copies them all, at ${width} px`, async ({
			page,
		}) => {
			await page.setViewportSize({ width, height: 844 })
			await openWord(page)
			await expect(page.getByRole('tablist')).toHaveCount(0)
			await expect(page.getByRole('main').getByRole('heading')).toHaveText([
				'serendipitously',
				'Translation',
				'Examples',
				'Sentences to reuse',
				'Typical mistake',
				'Nuance',
				'Near synonyms',
				'Goes with',
				'Practice',
			])
			await page.getByText('Name a lucky find in one word.').click()
			await expect(page.getByText('Answer: Serendipity.', { exact: true })).toBeVisible()
			await expect(
				page.getByRole('toolbar', { name: 'Card actions' }).getByRole('button'),
			).toHaveText(['Keep', 'Got it'])

			await page.getByRole('button', { name: 'More', exact: true }).click()

			const more = page.getByRole('dialog', { name: 'More' })

			await expect(more.getByRole('button', { name: 'Deeper' })).toBeDisabled()
			await more.getByRole('button', { name: 'Copy as Markdown' }).click()
			await expect(page.getByText('Copied as Markdown')).toBeVisible()

			const markdown = await page.evaluate(async () => navigator.clipboard.readText())

			expect(markdown).toContain('удачная находка')
			expect(markdown).toContain('pure serendipity')
			expect(markdown).toContain('Only if it led to a find.')
		})
	}
})
