// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { expect, test, type Locator, type Page } from '@playwright/test'

export function card(page: Page, name: string): Locator {
	return page.getByRole('article', { name, exact: true })
}

export async function loaded(page: Page): Promise<void> {
	await expect(page.locator('astro-island[client="load"]:not([ssr])')).toHaveCount(3)
}

export async function saved(
	page: Page,
	method: 'POST' | 'DELETE',
	input: () => Promise<void>,
): Promise<void> {
	const reply = page.waitForResponse(
		(response) => response.url().includes('/items/') && response.request().method() === method,
	)

	await input()

	const response = await reply

	expect(response.status()).toBe(200)
}

export async function attach(page: Page, name: string): Promise<void> {
	await test.info().attach(name, {
		body: await page.screenshot({ fullPage: true }),
		contentType: 'image/png',
	})
}
