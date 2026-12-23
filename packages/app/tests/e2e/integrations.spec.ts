// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { faker } from '@faker-js/faker'
import { expect, test } from '@playwright/test'

import { ownerServer } from './owner-server'
import { attach, settingsPages } from './settings-pages'

const { origin, startServer, createOwner } = ownerServer(20)

const { open } = settingsPages(origin)

test.describe('settings integrations', () => {
	test('links the guides and says what needs a device token', async ({ page }) => {
		const server = await startServer(test.info().config.configFile ?? '')

		try {
			await createOwner(page, server.code, faker.internet.password({ length: 16 }))
			await open(page, '/settings/integrations')

			const quickAction = page.getByRole('article', { name: 'Mac Quick Action' })

			await expect(quickAction).toContainText('Needs a device token')
			await expect(quickAction.getByRole('link', { name: 'How to set it up' })).toHaveAttribute(
				'href',
				/\/docs\/install\/mac-quick-action\.md$/u,
			)
		} finally {
			await server.stop()
		}
	})

	test('shows what a paired device can connect', async ({ page }) => {
		const server = await startServer(test.info().config.configFile ?? '')

		try {
			await createOwner(page, server.code, faker.internet.password({ length: 16 }))
			await page.setViewportSize({ width: 390, height: 844 })
			await open(page, '/settings/integrations')

			const quickAction = page.getByRole('article', { name: 'Mac Quick Action' })

			const created = await page.request.post(`${origin}/api/devices`, {
				headers: { origin },
				data: { name: 'Mac' },
			})

			expect(created.status()).toBe(201)
			await page.reload()
			await expect(quickAction).toContainText('Available')
			await attach(page, '390-available')
		} finally {
			await server.stop()
		}
	})
})
