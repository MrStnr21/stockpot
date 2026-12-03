// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { Database } from 'bun:sqlite'
import { faker } from '@faker-js/faker'
import { expect, test, type Page } from '@playwright/test'

import { ownerServer } from './owner-server'
import { seedToday } from './seed-today'

const { origin, startServer, createOwner } = ownerServer(14)

declare global {
	function recordPolicyViolation(directive: string): Promise<void>
}

async function waitForHydration(page: Page) {
	await expect(page.locator('astro-island[client="load"][ssr]')).toHaveCount(0)
}

async function collectPolicyViolations(page: Page) {
	const consoleErrors: string[] = []
	const pageErrors: string[] = []
	const violations: string[] = []

	page.on('console', (message) => {
		const text = message.text()

		if (message.type() === 'error' && /content security policy/iu.test(text)) {
			consoleErrors.push(text)
		}
	})
	page.on('pageerror', (error) => pageErrors.push(error.message))

	await page.exposeFunction('recordPolicyViolation', (directive: string) => {
		violations.push(directive)
	})
	await page.addInitScript(() => {
		document.addEventListener('securitypolicyviolation', (event) => {
			globalThis.recordPolicyViolation(event.effectiveDirective).catch(globalThis.reportError)
		})
	})

	return { consoleErrors, pageErrors, violations }
}

function seedSearchSuggestions(dataDir: string) {
	const html = [
		'<style>.chip { color: rgb(1, 2, 3) }</style>',
		'<div class="chip" style="padding: 3px">Search for Bun</div>',
		'<script>document.body.dataset.ran = "true"</script>',
	].join('')

	const db = new Database(`${dataDir}/stockpot.db`)

	try {
		db.run('PRAGMA busy_timeout = 5000')

		const card = db
			.query<{ noteId: number }, [string]>(
				`UPDATE explanations SET search_suggestions = ?1
				 WHERE depth = 1 AND note_id IN (SELECT id FROM notes WHERE text = 'Bun')
				 RETURNING note_id AS noteId`,
			)
			.get(html)

		if (card === null) {
			throw new Error('Could not seed Search Suggestions for Bun')
		}

		return card.noteId
	} finally {
		db.close()
	}
}

async function expectStyledSuggestions(page: Page) {
	const frame = page.frameLocator('iframe[srcdoc]')
	const chip = frame.getByText('Search for Bun', { exact: true })

	await expect(chip).toBeVisible()
	await expect.soft(chip).toHaveCSS('color', 'rgb(1, 2, 3)')
	await expect(chip).toHaveCSS('padding-top', '3px')
	await expect(frame.locator('body')).not.toHaveAttribute('data-ran')
	await expect(frame.owner()).toHaveAttribute(
		'sandbox',
		'allow-popups allow-popups-to-escape-sandbox',
	)
}

test.describe('content security policy', () => {
	test.use({ viewport: { width: 390, height: 844 } })

	let server: Awaited<ReturnType<typeof startServer>>
	let stopServer: (() => Promise<void>) | null = null

	test.beforeEach(async () => {
		server = await startServer(test.info().config.configFile ?? '')
		stopServer = server.stop
	})

	test.afterEach(async () => {
		await stopServer?.()
	})

	test('enforces a hash policy while the pages hydrate and the worker takes control', async ({
		context,
		page,
	}) => {
		const observed = await collectPolicyViolations(page)
		const password = faker.internet.password({ length: 16 })

		await page.goto(`${origin}/setup`)
		await waitForHydration(page)
		await expect
			.poll(async () => page.evaluate(() => navigator.serviceWorker.controller !== null))
			.toBe(true)
		await createOwner(page, server.code, password)
		seedToday(server.dataDir)

		await context.clearCookies()

		const response = await page.goto(`${origin}/signin`)
		const policy = (await response?.headerValue('content-security-policy')) ?? ''

		const scripts = policy
			.split(';')
			.map((directive) => directive.trim())
			.filter((directive) => directive.startsWith('script-src'))

		expect(scripts.find((directive) => directive.startsWith('script-src '))).toMatch(/'sha256-/u)
		expect(scripts.join(';')).not.toContain("'unsafe-inline'")
		expect(
			policy
				.split(';')
				.map((directive) => directive.trim())
				.filter((directive) => directive.startsWith('style-src')),
		).toEqual(["style-src 'self' 'unsafe-inline'"])
		await waitForHydration(page)
		await page.getByLabel('Password').fill(password)
		await page.getByRole('button', { name: 'Sign in' }).click()

		await expect(page).toHaveURL(`${origin}/`)
		await expect(page.getByRole('progressbar', { name: '0 of 3 read' })).toBeVisible()
		await waitForHydration(page)
		await page.getByRole('link', { name: 'Read the card: Bun' }).click()
		await expect(page.getByRole('heading', { level: 1, name: 'Bun' })).toBeVisible()
		await waitForHydration(page)

		await page.goto(`${origin}/notes`)
		await expect(page.getByRole('heading', { level: 1, name: 'Notes' })).toBeVisible()
		await waitForHydration(page)

		await page.goto(`${origin}/settings`)
		await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible()
		await waitForHydration(page)

		expect(observed).toEqual({ consoleErrors: [], pageErrors: [], violations: [] })
	})

	test("styles Google's search suggestions in their frame without policy violations", async ({
		page,
	}) => {
		const observed = await collectPolicyViolations(page)
		const password = faker.internet.password({ length: 16 })

		await createOwner(page, server.code, password)
		seedToday(server.dataDir)
		const noteId = seedSearchSuggestions(server.dataDir)

		await page.goto(`${origin}/notes/${noteId}`)
		await expectStyledSuggestions(page)

		await page.setViewportSize({ width: 1440, height: 900 })
		await page.goto(`${origin}/notes`)
		await waitForHydration(page)
		await page
			.getByRole('link', { name: /^Bun\b/u })
			.and(page.locator(`a[href="/notes/${noteId}"]`))
			.click()
		await expect(page).toHaveURL(`${origin}/notes?note=${noteId}`)
		await expectStyledSuggestions(page)

		expect(observed).toEqual({ consoleErrors: [], pageErrors: [], violations: [] })
	})
})
