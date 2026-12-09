// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { faker } from '@faker-js/faker'
import { expect, type Page } from '@playwright/test'

import {
	expectShortcutUnavailable,
	expectStep,
	pasteRejectedKey,
	rejectKeys,
	shoot,
	type onboardingFlow,
} from './onboarding-flow'
import { hydrated } from './settings-pages'

type Flow = ReturnType<typeof onboardingFlow>

/** Through notifications and the Shortcut, which a headless browser answers with Continue. */
async function finishQuickly(page: Page) {
	await page.getByRole('button', { name: 'I’ve added it' }).click()
	await hydrated(page)
	await page.getByRole('button', { name: 'Continue' }).click()
	await page.getByRole('button', { name: 'Continue' }).click()
	await expectStep(page, 'You’re set')
}

/**
 * Walks the first run once per screen size, and attaches the frames the boards show for it
 * (`settings-first-run-{390,768,1440}-*`). The page's size is set before; every walk starts
 * on an instance with no owner.
 */
// oxlint-disable-next-line typescript/explicit-module-boundary-types -- The helpers' types read best inferred.
export function boardWalks(flow: Flow) {
	const { createAccount, skipEngine, shootSetup } = flow

	/** Frames 01 to 08: the account, the rejected key, every step and a wrong password. */
	async function phone(page: Page, code: string, password: string) {
		await rejectKeys(page)
		await shootSetup(page)
		await createAccount(page, code, password)
		await shoot(page, '02')

		await pasteRejectedKey(page)
		await shoot(page, '03')

		await page.reload()
		await skipEngine(page)
		await shoot(page, '04')

		await page.getByRole('button', { name: 'I’ve added it' }).click()
		await hydrated(page)
		await expect(page.getByRole('button', { name: 'Continue' })).toBeVisible()
		await shoot(page, '05')

		await page.getByRole('button', { name: 'Continue' }).click()
		await expectShortcutUnavailable(page)
		await shoot(page, '06')

		await page.getByRole('button', { name: 'Continue' }).click()
		await expectStep(page, 'You’re set')
		await shoot(page, '07')

		await flow.openSignIn(page)
		await page.getByLabel('Password').fill(faker.internet.password({ length: 16 }))
		await page.getByRole('button', { name: 'Sign in' }).click()
		await expect(page.getByText('Wrong password.')).toBeVisible()
		await shoot(page, '08')
	}

	/** Frames 01 to 04: the account, the engine, the Home Screen and the done step. */
	async function tablet(page: Page, code: string, password: string) {
		await shootSetup(page)
		await createAccount(page, code, password)
		await shoot(page, '02')

		await skipEngine(page)
		await shoot(page, '03')

		await finishQuickly(page)
		await shoot(page, '04')
	}

	/** Frames 01 to 04: the account, the engine, the hand-off to the phone and sign-in. */
	async function desktop(page: Page, code: string, password: string) {
		await shootSetup(page)
		await createAccount(page, code, password)
		await shoot(page, '02')

		await skipEngine(page)
		await expect(page.getByRole('img', { name: 'QR code with the server address' })).toBeVisible()
		await shoot(page, '03')

		await flow.openSignIn(page)
		await shoot(page, '04')
	}

	return { phone, tablet, desktop }
}
