// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { faker } from '@faker-js/faker'
import { expect, test } from '@playwright/test'

import { ownerServer } from './owner-server'
import { attach, settingsPages } from './settings-pages'

const { origin, startServer, createOwner } = ownerServer(20)

const { open } = settingsPages(origin)

const botToken = '123456:TEST-not-a-real-token-000000000000'

const allowedUser = '987654321012'

test.describe('settings integrations', () => {
	test('links the guides and says that nothing is set up', async ({ page }) => {
		const server = await startServer(test.info().config.configFile ?? '')

		try {
			await createOwner(page, server.code, faker.internet.password({ length: 16 }))
			await open(page, '/settings/integrations')

			const telegram = page.getByRole('article', { name: 'Telegram bot' })
			const mcp = page.getByRole('article', { name: 'MCP server' })
			const quickAction = page.getByRole('article', { name: 'Mac Quick Action' })

			await expect(telegram).toContainText('Not set up')
			await expect(telegram.getByRole('link', { name: 'How to set it up' })).toHaveAttribute(
				'href',
				/\/docs\/install\/telegram\.md$/u,
			)
			await expect(mcp).toContainText('Needs a device token')
			await expect(mcp.getByRole('link', { name: 'How to set it up' })).toHaveAttribute(
				'href',
				/\/docs\/install\/mcp\.md$/u,
			)
			await expect(quickAction).toContainText('Needs a device token')
			await expect(quickAction.getByRole('link', { name: 'How to set it up' })).toHaveAttribute(
				'href',
				/\/docs\/install\/mac-quick-action\.md$/u,
			)
			await expect(page.getByRole('article', { name: 'Notion' })).toContainText('Not available yet')
		} finally {
			await server.stop()
		}
	})

	test('shows a configured bot and an MCP server without revealing the environment', async ({
		page,
	}) => {
		const server = await startServer(test.info().config.configFile ?? '', {
			STOCKPOT_TELEGRAM_BOT_TOKEN: botToken,
			STOCKPOT_TELEGRAM_ALLOWED_USERS: allowedUser,
			// A closed port: the bot's polls fail without reaching Telegram.
			HTTPS_PROXY: 'http://127.0.0.1:9',
		})

		try {
			await createOwner(page, server.code, faker.internet.password({ length: 16 }))
			await page.setViewportSize({ width: 390, height: 844 })
			await open(page, '/settings/integrations')

			const telegram = page.getByRole('article', { name: 'Telegram bot' })
			const mcp = page.getByRole('article', { name: 'MCP server' })
			const quickAction = page.getByRole('article', { name: 'Mac Quick Action' })

			await expect(telegram).toContainText('Configured')
			await attach(page, '390-configured')

			const created = await page.request.post(`${origin}/api/devices`, {
				headers: { origin },
				data: { name: 'MCP' },
			})

			expect(created.status()).toBe(201)
			await page.reload()
			await expect(mcp).toContainText('Available')
			await expect(quickAction).toContainText('Available')

			const integrations = await page.content()

			await open(page, '/settings')
			await expect(
				page.getByRole('main').getByRole('link', { name: /Integrations/u }),
			).toContainText('Telegram bot')

			const html = integrations + (await page.content())

			expect(html).not.toContain(botToken)
			expect(html).not.toContain(allowedUser)
		} finally {
			await server.stop()
		}
	})
})
