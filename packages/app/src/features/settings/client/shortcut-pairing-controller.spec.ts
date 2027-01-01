// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { afterEach, beforeEach, describe, expect, it, mock, type Mock } from 'bun:test'
import { faker } from '@faker-js/faker'
import { SettingsFetch } from '#tests/setup/settings-fetch'

import { en } from '#/lib/i18n/en'

import { shortcutPairing } from '../shared/shortcut-pairing'
import { NewDevice } from './devices-controller.svelte'
import { createSettingsApi } from './settings-api'
import { SettingsToasts } from './settings-toasts.svelte'

describe('Shortcut pairing controller', () => {
	const configuredOrigin = 'https://stockpot.example.test'
	const installUrl = 'https://www.icloud.com/shortcuts/example'
	let requests: SettingsFetch
	let toasts: SettingsToasts
	let token: string
	let pageOrigin: string
	let readStorage: Mock<() => null>

	beforeEach(() => {
		requests = new SettingsFetch()
		toasts = new SettingsToasts()
		token = `sp1_${faker.string.alphanumeric(43)}`
		pageOrigin = configuredOrigin
		readStorage = mock(() => null)
		Object.defineProperties(globalThis, {
			location: { configurable: true, get: () => ({ origin: pageOrigin }) },
			localStorage: { configurable: true, get: readStorage },
			sessionStorage: { configurable: true, get: readStorage },
		})
	})

	afterEach(() => {
		toasts.destroy()
		Reflect.deleteProperty(globalThis, 'location')
		Reflect.deleteProperty(globalThis, 'localStorage')
		Reflect.deleteProperty(globalThis, 'sessionStorage')
	})

	function deviceFor(publicOrigin: string, link: string | null) {
		return new NewDevice({
			api: createSettingsApi({ fetch: requests.fetch, signIn: mock<() => void>() }),
			toasts,
			strings: en.settings.errors,
			shortcut: shortcutPairing(publicOrigin, link),
		})
	}

	function answerCreated(name: string) {
		const device = {
			id: 1,
			name,
			hint: `sp1_…${token.slice(-4)}`,
			createdAt: '2026-11-19T08:00:00.000Z',
			lastUsedAt: null,
		}

		requests.answer({ device, token }, 201)
	}

	it('copies the setup code and opens only the published link', async () => {
		const pairing = deviceFor(configuredOrigin, installUrl)

		expect(pairing.name).toBe('iPhone Shortcut')
		pairing.name = 'My iPhone'
		answerCreated(pairing.name)
		await pairing.create()

		const setupCode = `${configuredOrigin}#${token}`
		const order: string[] = []
		const copies: string[] = []
		const opened: string[] = []
		const pending = Promise.withResolvers<undefined>()

		const clipboard = {
			writeText: async (text: string) => {
				order.push('copy')
				copies.push(text)
				await pending.promise
			},
		}

		function open(url: string) {
			order.push('open')
			opened.push(url)
		}

		expect(pairing.credential === setupCode).toBe(true)

		const installing = pairing.copyAndInstall(clipboard, open)

		expect(order).toEqual(['copy', 'open'])
		expect(opened).toEqual([installUrl])
		expect(pairing.copied).toBe(false)
		pending.resolve()
		await installing
		expect(pairing.copied).toBe(true)
		expect(copies.map((value) => value === setupCode)).toEqual([true])
		expect(requests.calls).toEqual([
			{ url: '/api/devices', method: 'POST', body: { name: 'My iPhone' } },
		])
		expect(readStorage).not.toHaveBeenCalled()

		pairing.done()

		expect(pairing).toMatchObject({
			token: null,
			credential: null,
			copied: false,
		})
		await pairing.copy(clipboard)
		await pairing.copyAndInstall(clipboard, open)
		expect(order).toEqual(['copy', 'open'])
	})

	it.each([
		['the HTTPS address the page is open at', 'https://stockpot.local', 'https://stockpot.local'],
		['the port of that address', 'https://stockpot.local:8443', 'https://stockpot.local:8443'],
		['the configured origin on plain HTTP', 'http://localhost:4321', configuredOrigin],
	])('puts %s into the setup code', async (_, opened, expected) => {
		pageOrigin = opened

		const pairing = deviceFor(configuredOrigin, installUrl)

		answerCreated(pairing.name)
		await pairing.create()

		expect(pairing.credential === `${expected}#${token}`).toBe(true)
	})

	it('marks the setup code copied after plain Copy so onboarding can finish', async () => {
		const pairing = deviceFor(configuredOrigin, installUrl)

		answerCreated(pairing.name)
		await pairing.create()
		expect(pairing.copied).toBe(false)

		const copies: string[] = []

		await pairing.copy({
			writeText: async (text) => {
				copies.push(text)
			},
		})

		expect(pairing.copied).toBe(true)
		expect(copies.map((value) => value === `${configuredOrigin}#${token}`)).toEqual([true])
	})

	it('drops a creation answer that arrives after leaving the page', async () => {
		const pairing = deviceFor(configuredOrigin, installUrl)

		answerCreated(pairing.name)

		const creating = pairing.create()

		pairing.done()
		await creating

		expect(pairing).toMatchObject({ token: null, credential: null, creating: false })
	})

	it.each([
		[configuredOrigin, null],
		['http://stockpot.example.test', installUrl],
	] as const)('never creates a device for a blocked pairing', async (origin, link) => {
		const pairing = deviceFor(origin, link)

		pairing.name = 'My iPhone'
		await pairing.create()

		expect(pairing).toMatchObject({ canCreate: false, token: null, credential: null })
		expect(requests.calls).toEqual([])
	})
})
