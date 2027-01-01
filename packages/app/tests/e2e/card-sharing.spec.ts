// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

/* More on an opened card, on an emulated iPhone and on a desktop: Delete, Share and Copy as Markdown. */
import { faker } from '@faker-js/faker'
import { devices, expect, test, type Page } from '@playwright/test'

import { ownerServer } from './owner-server'
import { seedCards } from './seed-cards'
import { sidebar } from './sidebar'

const { origin, startServer, createOwner } = ownerServer(27)

const password = faker.internet.password({ length: 16 })

const { viewport, userAgent, deviceScaleFactor, isMobile, hasTouch } = devices['iPhone 13']

const phone = { viewport, userAgent, deviceScaleFactor, isMobile, hasTouch }

type Sharing = 'works' | 'closed' | 'fails' | 'absent'

type Copying = 'works' | 'plain HTTP' | 'fails'

/**
 * Stands in for the browser's share sheet and clipboard. What a page's share sheet or plain copy got
 * is kept on its `html` element.
 */
async function setDevice(page: Page, sharing: Sharing, copying: Copying = 'works') {
	await page.addInitScript(
		([share, copy]) => {
			Reflect.deleteProperty(Navigator.prototype, 'share')
			Reflect.deleteProperty(Navigator.prototype, 'canShare')

			if (share !== 'absent') {
				Object.defineProperty(navigator, 'share', {
					value: async (data: ShareData) => {
						document.documentElement.dataset.shared = JSON.stringify(data)

						if (share !== 'works') {
							throw new DOMException('No.', share === 'closed' ? 'AbortError' : 'NotAllowedError')
						}
					},
				})
			}

			if (copy !== 'works') {
				Reflect.deleteProperty(Navigator.prototype, 'clipboard')
			}

			if (copy === 'fails') {
				Object.assign(document, { execCommand: () => false })
			}

			document.addEventListener('copy', () => {
				document.documentElement.dataset.copied = document.getSelection()?.toString()
			})
		},
		[sharing, copying] as const,
	)
}

async function openCard(page: Page, id: number | undefined) {
	await page.goto(`${origin}/notes/${id}`)
	await expect(page.locator('astro-island[client="load"]:not([ssr])')).toHaveCount(3)
}

async function openMore(page: Page) {
	await page.getByRole('button', { name: 'More', exact: true }).click()

	const more = page.getByRole('dialog', { name: 'More' })

	await expect(more).toBeVisible()

	return more
}

function cardBar(page: Page) {
	return page.getByRole('toolbar', { name: 'Card actions' })
}

async function readClipboard(page: Page) {
	return page.evaluate(async () => navigator.clipboard.readText())
}

test.describe('sharing and deleting an opened card', () => {
	let ids: Map<string, number>
	let stopServer: (() => Promise<void>) | null = null

	test.beforeEach(async ({ page, context }) => {
		const server = await startServer(test.info().config.configFile ?? '')

		stopServer = server.stop
		await createOwner(page, server.code, password)
		ids = seedCards(server.dataDir)
		await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin })
	})

	test.afterEach(async () => {
		await stopServer?.()
	})

	test.describe('on a phone', () => {
		test.use(phone)

		test('keeps Got it on the right, Keep on the left and Delete out of the bar', async ({
			page,
		}) => {
			await openCard(page, ids.get('02'))
			await expect(cardBar(page).getByRole('button')).toHaveText(['Keep', 'Got it'])

			const [keep, got] = await Promise.all(
				['Keep', 'Got it'].map(async (name) =>
					cardBar(page).getByRole('button', { name }).boundingBox(),
				),
			)

			expect(keep?.x).toBeLessThan(20)
			expect((got?.x ?? 0) + (got?.width ?? 0)).toBeGreaterThan(viewport.width - 20)
			expect(Math.min(keep?.height ?? 0, got?.height ?? 0)).toBeGreaterThanOrEqual(44)

			await openCard(page, ids.get('01'))
			await expect(cardBar(page).getByRole('button')).toHaveText(['Keep', 'Deeper', 'Got it'])
			await expect(page.getByRole('button', { name: 'Delete' })).toHaveCount(0)
		})

		test('deletes from More only after a yes, and Undo brings the card back', async ({ page }) => {
			const deletes: string[] = []

			page.on('request', (request) => {
				if (request.method() === 'DELETE') {
					deletes.push(request.url())
				}
			})
			await openCard(page, ids.get('06'))

			const question = page.getByRole('alertdialog', { name: 'Delete this note?' })

			const more = await openMore(page)

			await expect(more.getByRole('listitem').last()).toHaveText('Delete')
			await more.getByRole('button', { name: 'Delete' }).tap()
			await expect(question).toBeVisible()
			await expect(question.getByRole('button', { name: 'Cancel' })).toBeFocused()
			await question.getByRole('button', { name: 'Cancel' }).tap()
			await expect(question).toBeHidden()
			expect(deletes).toEqual([])

			const again = await openMore(page)

			await again.getByRole('button', { name: 'Delete' }).tap()
			await question.getByRole('button', { name: 'Delete' }).tap()
			await expect(page.getByRole('heading', { name: 'Note deleted' })).toBeVisible()
			expect(deletes).toEqual([`${origin}/api/notes/${ids.get('06')}`])
			await page.getByRole('button', { name: 'Undo' }).tap()
			await expect(page.getByRole('heading', { level: 1 })).toHaveText('Bauhaus')
		})

		test('hands the share sheet the answer and nothing about the note or the server', async ({
			page,
		}) => {
			await setDevice(page, 'works')
			await openCard(page, ids.get('16'))

			const sent: string[] = []

			// The service worker may still be fetching the app's own files; those are all plain reads.
			page.on('request', (request) => {
				if (request.method() !== 'GET' || !request.url().startsWith(origin)) {
					sent.push(`${request.method()} ${request.url()}`)
				}
			})

			const more = await openMore(page)

			await more.getByRole('button', { name: 'Share' }).tap()
			await expect(more).toBeHidden()

			const shared = (await page.locator('html').getAttribute('data-shared')) ?? ''

			expect(JSON.parse(shared)).toEqual({
				title: 'SQLite WAL',
				text: expect.stringMatching(/^# SQLite WAL\n\n## In short\n\n/u),
			})
			expect(shared).toContain('[Write-Ahead Logging](https://sqlite.org/wal.html)')
			expect(shared).not.toContain('Why a server sets journal_mode to WAL')
			expect(shared).not.toContain(new URL(origin).host)
			expect(sent).toEqual([])
		})

		test('says nothing when the share sheet is closed', async ({ page }) => {
			await setDevice(page, 'closed')
			await openCard(page, ids.get('02'))

			const more = await openMore(page)

			await more.getByRole('button', { name: 'Share' }).tap()
			await expect(more).toBeHidden()
			await expect(page.getByText('Copied as Markdown')).toHaveCount(0)
			await expect(page.getByRole('alert')).toHaveCount(0)
		})

		test('copies the card when the share sheet fails', async ({ page }) => {
			await setDevice(page, 'fails')
			await openCard(page, ids.get('02'))

			const more = await openMore(page)

			await more.getByRole('button', { name: 'Share' }).tap()
			await expect(
				page.getByText('Couldn’t open sharing. Copied as Markdown instead.'),
			).toBeVisible()
			expect(await readClipboard(page)).toMatch(/^# Bun\n\n## What it is\n\n/u)
		})
	})

	test('copies an older card with its further level at 1440 px, by keyboard', async ({ page }) => {
		await setDevice(page, 'absent')
		await page.setViewportSize({ width: 1440, height: 900 })
		await openCard(page, ids.get('14'))

		const button = page.getByRole('button', { name: 'More', exact: true })

		await button.focus()
		await page.keyboard.press('Enter')

		const more = page.getByRole('dialog', { name: 'More' })

		await expect(more.getByRole('button', { name: 'Share' })).toHaveCount(0)
		await more.getByRole('button', { name: 'Copy as Markdown' }).focus()
		await page.keyboard.press('Enter')
		await expect(page.getByText('Copied as Markdown')).toBeVisible()
		await expect(button).toBeFocused()

		const markdown = await readClipboard(page)

		expect(markdown).toMatch(/^# Bun runtime\n\n## What it is\n\n/u)
		expect(markdown).toContain('\n\n## In more depth\n\n### ')
		expect(markdown).toContain('\n\n## Sources\n\n- [')

		// The focus also comes back after the question that Delete asks.
		await page.keyboard.press('Enter')
		await more.getByRole('button', { name: 'Delete' }).focus()
		await page.keyboard.press('Enter')
		await expect(page.getByRole('alertdialog')).toBeVisible()
		await page.keyboard.press('Escape')
		await expect(page.getByRole('alertdialog')).toBeHidden()
		await expect(button).toBeFocused()
	})

	test('copies from the card beside the list on a page without the clipboard API', async ({
		page,
	}) => {
		await setDevice(page, 'absent', 'plain HTTP')
		await page.setViewportSize({ width: 1440, height: 900 })
		await page.goto(`${origin}/notes?note=${ids.get('03')}`)
		await expect(page.locator('astro-island[client="load"]:not([ssr])')).toHaveCount(3)
		await expect(cardBar(page).getByRole('button')).toHaveText(['Keep', 'Got it'])

		const more = await openMore(page)

		await more.getByRole('button', { name: 'Copy as Markdown' }).click()
		await expect(page.getByText('Copied as Markdown')).toBeVisible()
		await expect(page.locator('html')).toHaveAttribute(
			'data-copied',
			/^# Ollama\n\n## What it is\n\n/u,
		)

		const again = await openMore(page)

		await again.getByRole('button', { name: 'Delete' }).click()
		await page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click()
		await expect(page.getByRole('heading', { name: 'Note deleted' })).toBeVisible()
		await expect(sidebar(page).getByRole('link', { name: 'Ollama' })).toHaveCount(0)
	})

	test('says that the card could not be copied', async ({ page }) => {
		await setDevice(page, 'absent', 'fails')
		await openCard(page, ids.get('02'))

		const more = await openMore(page)

		await more.getByRole('button', { name: 'Copy as Markdown' }).click()
		await expect(page.getByRole('alert')).toHaveText(
			'Couldn’t copy the card. Your browser didn’t allow it.',
		)
	})

	test('offers neither sharing nor Delete while a card waits', async ({ page }) => {
		await setDevice(page, 'works')
		await openCard(page, ids.get('07'))

		const more = await openMore(page)

		await expect(more.getByRole('listitem')).toHaveText(['Change category', 'Archive'])
	})
})
