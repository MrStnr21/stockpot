// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { faker } from '@faker-js/faker'
import { expect, test, type Page } from '@playwright/test'

import { shortcutInstallUrl } from '#/features/settings/shared/links'

import { httpsProxy } from './https-proxy'
import { expectStep, onboardingFlow } from './onboarding-flow'
import { ownerServer } from './owner-server'
import { attach, hydrated, settingsPages } from './settings-pages'

const { origin: serverOrigin, startServer } = ownerServer(27)

const password = faker.internet.password({ length: 16 })

/* The instance is configured with a tailnet name, and the phone opens it at another HTTPS address. */
const configuredOrigin = 'https://stockpot.example.ts.net'

test.use({
	viewport: { width: 390, height: 844 },
	ignoreHTTPSErrors: true,
	permissions: ['clipboard-read', 'clipboard-write'],
})

/** Creates the device and installs; gives back the setup code after checking what was copied. */
async function pair(page: Page) {
	await hydrated(page)
	await expect(page.getByLabel('Name')).toHaveValue('iPhone Shortcut')
	await page.getByRole('button', { name: 'Create', exact: true }).click()

	const code = page.getByRole('region', { name: 'Setup code' }).locator('code')

	await expect(code).toBeVisible()

	const shown = await code.textContent()
	const setupCode = shown?.trim() ?? ''
	const opening = page.waitForEvent('popup')

	await page.getByRole('button', { name: 'Copy and install' }).click()

	const popup = await opening

	await expect(popup).toHaveURL(shortcutInstallUrl ?? '')
	await popup.close()
	await page.bringToFront()
	expect(await page.evaluate(async () => navigator.clipboard.readText())).toBe(setupCode)

	return setupCode
}

/** The setup code names `origin`, and its token signs in there, as the Shortcut uses the two. */
async function expectPaired(page: Page, setupCode: string, origin: string) {
	const [address = '', token = ''] = setupCode.split('#')

	expect(address).toBe(origin)
	expect(token).toMatch(/^sp1_/u)

	const response = await page.request.post(`${address}/api/shortcut`, {
		headers: { authorization: `Bearer ${token}`, cookie: '' },
		data: { v: 1, input: 'Kafka', url: null, step: null },
	})

	expect(response.status()).toBe(200)
}

test.describe('Shortcut pairing', () => {
	let server: Awaited<ReturnType<typeof startServer>> | null = null
	let proxy: Awaited<ReturnType<typeof httpsProxy>> | null = null

	test.beforeEach(async ({ context }) => {
		server = await startServer(test.info().config.configFile ?? '', {
			STOCKPOT_PUBLIC_ORIGIN: configuredOrigin,
		})
		proxy = await httpsProxy(serverOrigin)
		await context.route('https://www.icloud.com/**', async (route) => {
			await route.fulfill({ contentType: 'text/html', body: '<title>iCloud</title>' })
		})
	})

	test.afterEach(async () => {
		await proxy?.stop()
		await server?.stop()
	})

	test('pairs in the first run and again from Settings, at the address the phone has open', async ({
		page,
	}) => {
		const origin = proxy?.origin ?? ''
		const flow = onboardingFlow(origin)

		await flow.createAccount(page, server?.code ?? '', password)
		await flow.skipEngine(page)
		await page.getByRole('button', { name: 'I’ve added it' }).click()
		await expectStep(page, 'Get the morning digest')
		await hydrated(page)
		await page.getByRole('button', { name: 'Continue' }).click()
		await expectStep(page, 'Capture from anywhere')
		await expectPaired(page, await pair(page), origin)

		await page.getByRole('button', { name: 'Done', exact: true }).click()
		await expectStep(page, 'You’re set')
		await expect(page.getByText('Shortcut installed')).toBeVisible()
		await page.getByRole('button', { name: 'Add your first note' }).click()

		await settingsPages(origin).open(page, '/settings/devices')
		await attach(page, '390-shortcut-card')
		await page
			.getByRole('article', { name: 'Add to stockpot' })
			.getByRole('link', { name: 'Install the Shortcut' })
			.click()
		await expect(page).toHaveURL(`${origin}/settings/devices/new?for=shortcut`)
		await expectPaired(page, await pair(page), origin)

		await page.getByRole('button', { name: 'Done', exact: true }).click()
		await expect(page).toHaveURL(`${origin}/settings/devices`)
		await expect(page.getByText('iPhone Shortcut')).toHaveCount(2)
	})
})
