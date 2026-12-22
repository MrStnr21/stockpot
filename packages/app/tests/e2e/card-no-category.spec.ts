// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { which } from 'bun'
import { Database } from 'bun:sqlite'
import { faker } from '@faker-js/faker'
import { expect, test, type Page } from '@playwright/test'
import * as v from 'valibot'

import { ownerServer, routeToAgentCommand } from './owner-server'
import { seedCards } from './seed-cards'

const { origin, startServer, createOwner } = ownerServer(21)

const password = faker.internet.password({ length: 16 })

const command = `${which('bun') ?? 'bun'} '${import.meta.dirname}/fake-agent.ts' --signed-out`

const category = v.object({ id: v.number() })

const categoryList = v.object({ categories: v.array(category) })

/** Takes every note out of its category, and makes How it works of `draft` a draft nothing rewrites. */
function unfileNotes(dataDir: string, draft: number) {
	const db = new Database(`${dataDir}/stockpot.db`)

	try {
		db.run('PRAGMA busy_timeout = 5000')
		db.run('UPDATE notes SET category_id = NULL')
		db.run('UPDATE explanations SET is_draft = 1 WHERE note_id = ?1 AND depth = 2', [draft])
	} finally {
		db.close()
	}
}

async function deleteEveryCategory(page: Page) {
	const response = await page.request.get(`${origin}/api/categories`)
	const { categories } = v.parse(categoryList, await response.json())

	const deleted = await Promise.all(
		categories.map(async ({ id }) =>
			page.request.delete(`${origin}/api/categories/${id}`, { headers: { origin } }),
		),
	)

	expect(deleted.map((answer) => answer.status())).toEqual(categories.map(() => 204))
}

test.describe('a deeper level when every category is deleted', () => {
	let stopServer: (() => Promise<void>) | null = null

	test.beforeEach(async ({ page }) => {
		const server = await startServer(test.info().config.configFile ?? '', {
			STOCKPOT_AGENT_COMMAND: command,
		})

		stopServer = server.stop
		await createOwner(page, server.code, password)
		await page.setViewportSize({ width: 390, height: 844 })
		routeToAgentCommand(server.dataDir)
		const id = seedCards(server.dataDir).get('14')

		if (id === undefined) {
			throw new Error('The deeper level frame was not seeded.')
		}

		unfileNotes(server.dataDir, id)
		await deleteEveryCategory(page)
		await page.goto(`${origin}/notes/${id}`)
		await expect(page.locator('astro-island[client="load"]:not([ssr])')).toHaveCount(1)
	})

	test.afterEach(async () => {
		await stopServer?.()
	})

	test('says why Hands-on was not written and offers Try again', async ({ page }) => {
		await page.getByRole('tab', { name: 'Hands-on', exact: true }).click()
		await page.getByRole('button', { name: 'Research now', exact: true }).click()

		await expect(page.getByRole('heading', { name: 'Couldn’t write this level' })).toBeVisible({
			timeout: 15_000,
		})
		await expect(
			page.getByText(
				'There is no category to write it in. Add one under Categories in Settings, then try again.',
				{ exact: true },
			),
		).toBeVisible()
		await expect(page.getByRole('button', { name: 'Try again', exact: true })).toBeEnabled()
	})

	test('says why the draft of How it works was not rewritten', async ({ page }) => {
		await page.getByRole('tab', { name: 'How it works', exact: true }).click()
		await page.getByRole('button', { name: 'Rewrite now', exact: true }).click()

		await expect(
			page.getByText(
				'Draft. Written by the backup engine while the main one was at its limit. It wasn’t rewritten: there is no category left. Add one under Categories in Settings.',
				{ exact: true },
			),
		).toBeVisible({ timeout: 15_000 })
		await expect(page.getByRole('button', { name: 'Rewrite now', exact: true })).toBeEnabled()
	})
})
