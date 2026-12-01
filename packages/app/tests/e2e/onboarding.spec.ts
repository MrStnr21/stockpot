// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { which } from 'bun'
import { faker } from '@faker-js/faker'
import { expect, test } from '@playwright/test'
import * as v from 'valibot'

import { boardWalks } from './onboarding-boards'
import {
	expectChecklist,
	expectStep,
	onboardingFlow,
	pasteRejectedKey,
	rejectKeys,
	storedStep,
} from './onboarding-flow'
import { ownerServer, routeToAgentCommand } from './owner-server'
import { hydrated } from './settings-pages'

const { origin, startServer } = ownerServer(11)

const flow = onboardingFlow(origin)

const walks = boardWalks(flow)

const { createAccount, signInAgain, skipEngine, saveFirstNote } = flow

const fiveMinutes = 300_000

const password = faker.internet.password({ length: 16 })

/* The fake agent suggests Technology for every note, so the sheet has a suggestion to pick. */
const agentCommand = `${which('bun') ?? 'bun'} '${import.meta.dirname}/fake-agent.ts'`

const geminiSettings = v.object({ apiKey: v.string() })

const publicSettings = v.object({ engines: v.object({ gemini: geminiSettings }) })

const createdDevice = v.object({ token: v.string() })

test.describe('first run', () => {
	let server: Awaited<ReturnType<typeof startServer>> | null = null

	function code() {
		return server?.code ?? ''
	}

	function dataDir() {
		return server?.dataDir ?? ''
	}

	test.beforeEach(async () => {
		server = await startServer(test.info().config.configFile ?? '', {
			STOCKPOT_AGENT_COMMAND: agentCommand,
		})
		routeToAgentCommand(server.dataDir)
	})

	test.afterEach(async () => {
		await server?.stop()
	})

	test.describe('on the phone', () => {
		test.use({ viewport: { width: 390, height: 844 } })

		test('goes from an empty database to the first note in under five minutes', async ({
			page,
		}) => {
			test.setTimeout(fiveMinutes + 60_000)

			const started = Date.now()

			await rejectKeys(page)
			await createAccount(page, code(), password)

			const key = await pasteRejectedKey(page)
			const settings = await page.request.get(`${origin}/api/settings`)

			expect(v.parse(publicSettings, await settings.json()).engines.gemini.apiKey).toBe('not set')
			expect(await page.content()).not.toContain(key)
			await expect(page.getByLabel('Gemini API key')).toHaveValue('')

			await page.reload()
			await expectStep(page, 'Connect an engine')

			await skipEngine(page)
			await expectStep(page, 'Add stockpot to your Home Screen')
			await page.reload()
			await expectStep(page, 'Add stockpot to your Home Screen')

			await page.getByRole('button', { name: 'I’ve added it' }).click()
			await expectStep(page, 'Get the morning digest')

			// A headless browser has denied notifications: the step says so and moves on.
			await hydrated(page)
			await page.getByRole('button', { name: 'Continue' }).click()
			await expectStep(page, 'Capture from anywhere')
			await expect(page.getByText('Not available yet')).toBeVisible()

			await page.getByRole('button', { name: 'Continue' }).click()
			await expectStep(page, 'You’re set')
			await expectChecklist(page)

			await page.getByRole('button', { name: 'Add your first note' }).click()
			await saveFirstNote(page, 'Kafka')

			expect(Date.now() - started).toBeLessThan(fiveMinutes)

			await page.goto(`${origin}/onboarding`)
			await expect(page).toHaveURL(`${origin}/`)
			await expectStep(page, 'Today')
		})

		test('resumes on the stored step when a phone with no cookie signs in', async ({
			page,
			browser,
		}) => {
			await createAccount(page, code(), password)
			await skipEngine(page)

			// The Home Screen app opens `/` with no cookie, signs in and lands where the first run stopped.
			const phone = await browser.newContext({ viewport: { width: 390, height: 844 } })

			try {
				const other = await phone.newPage()

				await signInAgain(other, password)
				await expectStep(other, 'Add stockpot to your Home Screen')
			} finally {
				await phone.close()
			}
		})

		test('matches the boards on the phone', async ({ page }) => {
			test.setTimeout(120_000)
			await walks.phone(page, code(), password)
		})
	})

	test.describe('on a bigger screen', () => {
		test('hands a desk browser over to the phone', async ({ page }) => {
			await page.setViewportSize({ width: 1440, height: 900 })
			await createAccount(page, code(), password)
			await skipEngine(page)

			await expectStep(page, 'Continue on your phone')
			await expect(page.getByRole('img', { name: 'QR code with the server address' })).toBeVisible()
			await expect(page.getByText(origin, { exact: true })).toBeVisible()

			await page.getByRole('button', { name: 'Use stockpot here instead' }).click()

			await expectStep(page, 'Get the morning digest')
		})

		test('shows the iPad copy in a centred card at 768 px', async ({ page }) => {
			await page.setViewportSize({ width: 768, height: 1024 })
			await createAccount(page, code(), password)
			await skipEngine(page)

			await expectStep(page, 'Add stockpot to your Home Screen')
			await expect(
				page.getByText('On iPad, notifications only reach apps on the Home Screen.'),
			).toBeVisible()
			await expect(page.getByText('next to the address bar')).toBeVisible()
			await expect(page.getByText('On iPhone, notifications only reach apps')).toBeHidden()
			await expect(page.getByText('Continue on your phone')).toBeHidden()

			const card = await page.locator('main > div').boundingBox()

			expect(card?.width).toBe(440)
			expect((card?.x ?? 0) + (card?.width ?? 0) / 2).toBeCloseTo(384, 0)
		})

		test('matches the boards at 768 px', async ({ page }) => {
			test.setTimeout(120_000)
			await page.setViewportSize({ width: 768, height: 1024 })
			await walks.tablet(page, code(), password)
		})

		test('matches the boards at 1440 px', async ({ page }) => {
			test.setTimeout(120_000)
			await page.setViewportSize({ width: 1440, height: 900 })
			await walks.desktop(page, code(), password)
		})
	})

	test.describe('access', () => {
		const step = { step: 'engine', choice: 'skip' }

		test('sends a visitor with no session to sign in and changes nothing', async ({
			page,
			browser,
		}) => {
			await createAccount(page, code(), password)

			const visitor = await browser.newContext()

			try {
				const other = await visitor.newPage()

				await other.goto(`${origin}/onboarding`)
				await expect(other).toHaveURL(`${origin}/signin`)

				const posted = await visitor.request.post(`${origin}/onboarding`, {
					form: step,
					headers: { origin },
					maxRedirects: 0,
				})

				expect(posted.status()).toBe(303)
				expect(posted.headers().location).toBe('/signin')
			} finally {
				await visitor.close()
			}

			expect(storedStep(dataDir())).toBe('engine')
		})

		test('refuses a device token as it does a visitor', async ({ page, playwright }) => {
			await createAccount(page, code(), password)

			const created = await page.request.post(`${origin}/api/devices`, {
				headers: { origin },
				data: { name: 'iPhone Shortcut' },
			})

			expect(created.status()).toBe(201)

			const { token } = v.parse(createdDevice, await created.json())

			const device = await playwright.request.newContext({
				extraHTTPHeaders: { authorization: `Bearer ${token}` },
			})

			try {
				const posted = await device.post(`${origin}/onboarding`, { form: step, maxRedirects: 0 })

				expect(posted.status()).toBe(303)
				expect(posted.headers().location).toBe('/signin')

				const read = await device.get(`${origin}/onboarding`, { maxRedirects: 0 })

				expect(read.status()).toBe(303)
				expect(read.headers().location).toBe('/signin')
			} finally {
				await device.dispose()
			}

			expect(storedStep(dataDir())).toBe('engine')
		})

		test('refuses a cross-site post even with the owner’s cookie', async ({ page }) => {
			await createAccount(page, code(), password)

			const posted = await page.request.post(`${origin}/onboarding`, {
				form: step,
				headers: { 'sec-fetch-site': 'cross-site' },
				maxRedirects: 0,
			})

			expect(posted.status()).toBe(403)
			expect(storedStep(dataDir())).toBe('engine')
		})

		test('does not set up a second owner and keeps the first password', async ({
			page,
			browser,
			playwright,
		}) => {
			await createAccount(page, code(), password)

			const second = faker.internet.password({ length: 16 })
			const visitor = await playwright.request.newContext()

			try {
				const posted = await visitor.post(`${origin}/setup`, {
					form: { code: code(), password: second, confirmation: second },
					headers: { origin },
					maxRedirects: 0,
				})

				expect(posted.status()).toBe(303)
				expect(posted.headers().location).toBe('/signin')
			} finally {
				await visitor.dispose()
			}

			const returning = await browser.newContext()

			try {
				await signInAgain(await returning.newPage(), password)
			} finally {
				await returning.close()
			}

			expect(storedStep(dataDir())).toBe('engine')
		})
	})
})
