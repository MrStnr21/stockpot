// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { Database } from 'bun:sqlite'
import { faker } from '@faker-js/faker'
import { expect, type Page } from '@playwright/test'
import * as v from 'valibot'

import { attach, hydrated, shortcutBlockMessage } from './settings-pages'

const storedOnboarding = v.object({ step: v.string() })

/** The done step's rows, in order: their text and `data-done`. */
const skippedEverything = {
	texts: [
		'Account',
		'Gemini skipped: Settings › Engines',
		'On the Home Screen',
		'Notifications off: Settings › App',
		'Shortcut skipped: Settings › Devices',
	],
	done: ['true', 'false', 'true', 'false', 'false'],
}

/** The step the first run is stored at, read from the database itself. */
export function storedStep(dataDir: string): string {
	const db = new Database(`${dataDir}/stockpot.db`, { readonly: true })

	try {
		const row = db
			.query<{ value: string }, []>("SELECT value FROM settings WHERE key = 'onboarding'")
			.get()

		const stored: unknown = JSON.parse(row?.value ?? '{}')

		return v.parse(storedOnboarding, stored).step
	} finally {
		db.close()
	}
}

/** Google never answers: the engine test is fulfilled here, as a rejected key. */
export async function rejectKeys(page: Page): Promise<void> {
	await page.route('**/api/engines/gemini/test', async (route) => {
		await route.fulfill({
			json: { engine: 'gemini', testedAt: new Date().toISOString(), outcome: 'auth' },
		})
	})
}

/** Pastes a made-up key and continues; the mocked test rejects it. Gives back the key. */
export async function pasteRejectedKey(page: Page): Promise<string> {
	const key = faker.string.alphanumeric(39)

	await hydrated(page)
	await page.getByLabel('Gemini API key').fill(key)
	await page.getByRole('button', { name: 'Continue' }).click()
	await expect(
		page.getByText('Google rejected this key. Check that it was copied whole.'),
	).toBeVisible()
	await expect(page.getByRole('button', { name: 'Try again' })).toBeDisabled()

	return key
}

/** The step's title, as its heading. */
export async function expectStep(page: Page, title: string): Promise<void> {
	await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible()
}

export async function expectShortcutUnavailable(page: Page): Promise<void> {
	await expect(page.getByText(shortcutBlockMessage)).toBeVisible()
	await expect(page.getByRole('textbox', { name: 'Name', exact: true })).toHaveCount(0)
	await expect(page.getByRole('button', { name: 'Copy and install' })).toHaveCount(0)
	await expect(page.getByRole('button', { name: 'Done', exact: true })).toHaveCount(0)
}

/** The done step's checklist when only the Home Screen was marked done. */
export async function expectChecklist(page: Page): Promise<void> {
	const rows = page.locator('li[data-done]')

	await expect(rows).toHaveText(skippedEverything.texts)

	const done = await rows.evaluateAll((items) => items.map((item) => item.dataset.done))

	expect(done).toEqual(skippedEverything.done)
}

/** Full-page screenshots of the frame in both schemes, named as the board's. */
export async function shoot(page: Page, frame: string): Promise<void> {
	const width = page.viewportSize()?.width

	for (const scheme of ['light', 'dark'] as const) {
		// oxlint-disable-next-line no-await-in-loop -- One scheme after the other, on one page.
		await page.emulateMedia({ colorScheme: scheme })
		// oxlint-disable-next-line no-await-in-loop -- Each screenshot right after its scheme.
		await attach(page, `${width}-${scheme}-${frame}`)
	}
}

/** The steps that open pages on the server at `origin`; the others are exported on their own. */
// oxlint-disable-next-line typescript/explicit-module-boundary-types -- The helpers' types read best inferred.
export function onboardingFlow(origin: string) {
	/** The setup page's form with the code from the server log, which opens the first run. */
	async function createAccount(page: Page, code: string, password: string) {
		await page.goto(`${origin}/`)
		await expect(page).toHaveURL(`${origin}/setup`)
		await hydrated(page)
		await page.getByLabel('Setup code').fill(code)
		await page.getByLabel('Password', { exact: true }).fill(password)
		await page.getByLabel('Repeat the password').fill(password)
		await page.getByRole('button', { name: 'Create account' }).click()
		await expect(page).toHaveURL(`${origin}/onboarding`)
		await expect(page.getByText('Step 2 of 5')).toBeVisible()
		await expect(page.getByRole('heading', { level: 1, name: 'Connect an engine' })).toBeVisible()
	}

	/** Signs the owner in again, which Today sends on to the stored step. */
	async function signInAgain(page: Page, password: string) {
		await page.goto(`${origin}/signin`)
		await page.getByLabel('Password').fill(password)
		await page.getByRole('button', { name: 'Sign in' }).click()
		await expect(page).toHaveURL(`${origin}/onboarding`)
	}

	async function skipEngine(page: Page) {
		await page.getByRole('button', { name: 'Skip for now' }).click()
		await expect(page).toHaveURL(`${origin}/onboarding`)
	}

	/** Types the first word into the sheet `/add` opens, takes the suggestion and saves it. */
	async function saveFirstNote(page: Page, word: string) {
		const sheet = page.getByRole('dialog', { name: 'New note' })

		await expect(page).toHaveURL(`${origin}/add`)
		await expect(page.locator('astro-island[client="idle"]:not([ssr])')).toHaveCount(1)
		await sheet.getByRole('textbox', { name: 'Word, term or idea' }).fill(word)
		await expect(sheet.getByRole('button', { name: 'Technology' })).toHaveAttribute(
			'aria-pressed',
			'true',
		)
		await page.keyboard.press('ControlOrMeta+Enter')
		await expect(page.getByText(`Saved: ${word}`)).toBeVisible()
	}

	/** The setup frame, as a visitor sees it before there is an owner. */
	async function shootSetup(page: Page) {
		await page.goto(`${origin}/setup`)
		await hydrated(page)
		await shoot(page, '01')
	}

	/** The sign-in page, as a returning visitor sees it with no cookie. */
	async function openSignIn(page: Page) {
		await page.context().clearCookies()
		await page.goto(`${origin}/signin`)
		await hydrated(page)
	}

	return { createAccount, signInAgain, skipEngine, saveFirstNote, shootSetup, openSignIn }
}
