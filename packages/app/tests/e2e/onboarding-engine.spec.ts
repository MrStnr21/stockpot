// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { faker } from '@faker-js/faker'
import { expect, test } from '@playwright/test'

import { onboardingFlow } from './onboarding-flow'
import { ownerServer } from './owner-server'

const { origin, startServer } = ownerServer(23)

const { createAccount } = onboardingFlow(origin)

test.describe('the engine step', () => {
	let server: Awaited<ReturnType<typeof startServer>> | null = null

	test.beforeEach(async () => {
		server = await startServer(test.info().config.configFile ?? '')
	})

	test.afterEach(async () => {
		await server?.stop()
	})

	test('says in English and Russian that cards may need billing', async ({ page, browser }) => {
		await createAccount(page, server?.code ?? '', faker.internet.password({ length: 16 }))

		await expect(page.getByText('Google may require billing for it.')).toBeVisible()
		await expect(page.getByRole('link', { name: 'Get a key in Google AI Studio' })).toBeVisible()
		await expect(page.getByText('On the free tier Google may use what you send')).toBeVisible()

		const russian = await browser.newContext({
			locale: 'ru-RU',
			storageState: await page.context().storageState(),
		})

		try {
			const other = await russian.newPage()

			await other.goto(`${origin}/onboarding`)
			await expect(other.getByText('Google может потребовать подключить оплату.')).toBeVisible()
			await expect(
				other.getByRole('link', { name: 'Получите ключ в Google AI Studio' }),
			).toBeVisible()
			await expect(other.getByText('На бесплатном тарифе Google может использовать')).toBeVisible()
		} finally {
			await russian.close()
		}
	})
})
