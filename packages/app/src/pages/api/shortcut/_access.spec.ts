// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import type { Database } from 'bun:sqlite'
import { afterEach, beforeEach, describe, expect, it, mock, spyOn } from 'bun:test'
import { sendThroughMiddleware, signedInInstance, type SignedInInstance } from '#tests/setup/auth'
import { createTestDb } from '#tests/setup/db'
import { postShortcut, shortcutTestOrigin } from '#tests/setup/shortcut'

import * as instance from '#/server/db/instance'
import { createLogger, log } from '#/server/log'

import { GET as listDevices } from '../devices'

const capture = { v: 1, input: 'Kafka', url: 'https://example.test/article', step: 'all:save' }

describe('Shortcut route access', () => {
	let sqlite: Database
	let signedIn: SignedInInstance

	beforeEach(async () => {
		const { db, sqlite: connection } = await createTestDb()

		sqlite = connection
		signedIn = signedInInstance(db, shortcutTestOrigin)
		spyOn(instance, 'instanceDb').mockResolvedValue(db)
	})

	afterEach(() => {
		mock.restore()
		sqlite.close()
	})

	it.each([undefined, 'not-a-device-token'])('requires a live credential', async (bearer) => {
		const response = await postShortcut(signedIn, JSON.stringify(capture), {
			bearer,
			session: false,
		})

		expect([response.status, await response.json()]).toMatchObject([
			401,
			{ error: { code: 'unauthorized' } },
		])
		expect(instance.instanceDb).not.toHaveBeenCalled()
	})

	it('refuses the device on its next call after revocation', async () => {
		const { device, token } = signedIn.auth.devices.create('Shortcut')
		const options = { bearer: token }
		const body = JSON.stringify(capture)
		const first = await postShortcut(signedIn, body, options)

		expect(first.status).toBe(200)
		expect(signedIn.auth.devices.revoke(device.id)).toBe(true)

		const reads = spyOn(instance, 'instanceDb').mockClear()
		const revoked = await postShortcut(signedIn, body, options)

		expect([revoked.status, await revoked.json()]).toMatchObject([
			401,
			{ error: { code: 'unauthorized' } },
		])
		// The route never opens the database, so the capture is not saved.
		expect(reads).not.toHaveBeenCalled()
	})

	it('returns a clipboard banner for a valid capture beyond the input limit', async () => {
		const input = ` ${'x'.repeat(12_001)} `
		const body = JSON.stringify({ ...capture, input })

		const response = await postShortcut(signedIn, body)

		expect([response.status, response.headers.get('cache-control'), await response.json()]).toEqual(
			[
				200,
				'no-store',
				{
					v: 1,
					kind: 'done',
					title: 'Not saved',
					body: 'Too long for one note. The text is on your clipboard; paste a shorter selection.',
				},
			],
		)
		expect(instance.instanceDb).not.toHaveBeenCalled()
	})

	it('cannot use the Shortcut token on the session-only devices route', async () => {
		const { token } = signedIn.auth.devices.create('Shortcut')

		const request = new Request(`${shortcutTestOrigin}/api/devices`, {
			headers: { authorization: `Bearer ${token}` },
		})

		const response = await sendThroughMiddleware(
			{ auth: signedIn.auth, publicOrigin: shortcutTestOrigin },
			{ request },
			listDevices,
		)

		expect(response.status).toBe(403)
	})

	it('only logs a sanitized route failure, even if an error contains request values', async () => {
		const { token } = signedIn.auth.devices.create('Shortcut')
		const messages: string[] = []

		const logger = createLogger((_level, line) => {
			messages.push(line)
		})

		const errors = spyOn(log, 'error').mockImplementation(logger.error)

		spyOn(instance, 'instanceDb').mockRejectedValueOnce(
			new Error(`Bad read: ${capture.input} ${capture.url} ${capture.step} ${token}`),
		)

		const response = await postShortcut(signedIn, JSON.stringify(capture), { bearer: token })
		const body = await response.text()
		const logged = messages.join('\n')

		expect(response.status).toBe(500)
		expect(errors).toHaveBeenCalledTimes(1)
		expect(logged).toContain('"path":"/api/shortcut"')
		expect(logged).toContain('"method":"POST"')
		expect(
			[capture.input, capture.url, capture.step, token].some(
				(value) => logged.includes(value) || body.includes(value),
			),
		).toBe(false)
	})
})
