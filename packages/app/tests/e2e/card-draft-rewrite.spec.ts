// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { which } from 'bun'
import { Database } from 'bun:sqlite'
import { faker } from '@faker-js/faker'
import { expect, test, type Page } from '@playwright/test'

import { ownerServer, routeToAgentCommand } from './owner-server'
import { seedCards } from './seed-cards'

const { origin, startServer, createOwner } = ownerServer(19)

const password = faker.internet.password({ length: 16 })

const command = `${which('bun') ?? 'bun'} '${import.meta.dirname}/fake-agent.ts' --signed-out`

const draftKeyText =
	'Draft. Written by the backup engine while the main one was at its limit. It wasn’t rewritten: the main engine rejected its key. Check it in Engine settings.'

const draftSignInText =
	'Draft. Written by the backup engine while the main one was at its limit. It wasn’t rewritten: the agent command isn’t signed in. Sign in to it on the server.'

function seedFailedRewrites(dataDir: string, first: number, deeper: number) {
	const db = new Database(`${dataDir}/stockpot.db`)
	const failedAt = Date.now() - 60_000

	try {
		db.run('PRAGMA busy_timeout = 5000')
		db.transaction(() => {
			db.run(
				"UPDATE explanations SET is_draft = 1, engine = 'openai-compatible' WHERE note_id = ?1 AND depth = 2",
				[deeper],
			)
			db.run(
				`INSERT INTO jobs (kind, payload, priority, run_at, status, attempts, last_error,
					finished_at, created_at, updated_at)
				VALUES ('deeper', ?1, 0, ?2, 'failed', 1, 'The engine failed: auth', ?2, ?2, ?2)`,
				[JSON.stringify({ noteId: deeper, depth: 2 }), failedAt],
			)
			db.run(
				`UPDATE jobs SET status = 'failed', attempts = 1, last_error = 'The engine failed: auth',
					run_at = ?1, finished_at = ?1, updated_at = ?1
				WHERE kind = 'research' AND status = 'queued' AND json_extract(payload, '$.noteId') = ?2`,
				[failedAt, first],
			)
		})()
	} finally {
		db.close()
	}
}

async function openCard(page: Page, id: number) {
	await page.goto(`${origin}/notes/${id}`)
	await expect(page.locator('astro-island[client="load"]:not([ssr])')).toHaveCount(1)
}

async function rewrite(page: Page, id: number, endpoint: 'research' | 'deeper') {
	await expect(page.getByText(draftKeyText, { exact: true })).toBeVisible()

	const queued = page.waitForResponse(
		(response) =>
			response.url() === `${origin}/api/notes/${id}/${endpoint}` &&
			response.request().method() === 'POST',
	)

	await page.getByRole('button', { name: 'Rewrite now', exact: true }).click()
	const response = await queued

	expect(response.status()).toBe(202)
	await expect(page.getByText(draftSignInText, { exact: true })).toBeVisible({ timeout: 15_000 })

	return response
}

test.describe('rewriting a draft after a rejected key', () => {
	let first: number
	let deeper: number
	let stopServer: (() => Promise<void>) | null = null

	test.beforeEach(async ({ page }) => {
		const server = await startServer(test.info().config.configFile ?? '', {
			STOCKPOT_AGENT_COMMAND: command,
		})

		stopServer = server.stop
		await createOwner(page, server.code, password)
		await page.setViewportSize({ width: 390, height: 844 })
		routeToAgentCommand(server.dataDir)
		const ids = seedCards(server.dataDir)
		const firstId = ids.get('12')
		const deeperId = ids.get('14')

		if (firstId === undefined || deeperId === undefined) {
			throw new Error('The draft rewrite frames were not seeded.')
		}

		first = firstId
		deeper = deeperId
		seedFailedRewrites(server.dataDir, first, deeper)
	})

	test.afterEach(async () => {
		await stopServer?.()
	})

	test('asks for a rewrite of How it works and links its banner to settings', async ({ page }) => {
		await openCard(page, deeper)
		await page.getByRole('tab', { name: 'How it works', exact: true }).click()

		const response = await rewrite(page, deeper, 'deeper')

		expect(response.request().postData()).toBe('{"now":true,"redo":2}')
		await page.getByRole('link', { name: 'Engine settings', exact: true }).click()
		await expect(page).toHaveURL(`${origin}/settings/engines`)
	})

	test('asks for a rewrite of the first card through Research now', async ({ page }) => {
		await openCard(page, first)
		await rewrite(page, first, 'research')
	})
})
