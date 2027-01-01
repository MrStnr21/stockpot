// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { afterEach, beforeEach, describe, expect, it, mock, spyOn } from 'bun:test'
import { createTestDb, type TestDb } from '#tests/setup/db'
import { fakePushFetch, pushClient, pushRequest } from '#tests/setup/push'

import type { Locale } from '#/lib/i18n'
import { pushSubscriptions } from '#/server/db/schema/push'
import { log } from '#/server/log'

import { digestMessage, readyMessage, type PushMessage } from './messages'
import { createPushSender } from './send'
import { saveSubscription } from './subscriptions'

const publicOrigin = 'https://stockpot.example.ts.net'

const earlierOrigin = 'https://stockpot.example.org'

function ready(locale: Locale) {
	return readyMessage(
		{ noteId: 7, term: 'Kafka', isPrivate: false, category: 'Technology', report: null },
		locale,
	)
}

function digest(locale: Locale) {
	return digestMessage({ notes: [{ term: 'Bun', isPrivate: false }], minutes: 1 }, locale)
}

describe('the address a notification opens', () => {
	let db: TestDb

	beforeEach(async () => {
		;({ db } = await createTestDb())
		spyOn(log, 'info').mockImplementation(() => {
			// Keep the key creation message out of the test log.
		})
	})

	afterEach(() => {
		mock.restore()
	})

	/** The payload a browser with this stored origin gets, as text. */
	async function payloadFor(
		origin: string | null,
		build: (locale: Locale) => PushMessage | null = ready,
	) {
		const { subscription, decrypt } = await pushClient()
		const fetchMock = fakePushFetch()

		const sender = createPushSender({
			db,
			subject: 'https://example.org/source',
			origin: publicOrigin,
			fetch: fetchMock,
		})

		db.delete(pushSubscriptions).run()
		saveSubscription(db, subscription, { locale: 'en', origin })
		await sender.send(build)

		return decrypt(pushRequest(fetchMock).body)
	}

	it.each([
		['a Ready message', ready, '/notes/7'],
		['a digest', digest, '/'],
	])(
		'is absolute and declarative for %s at the public origin, a path elsewhere',
		async (_case, build, path) => {
			const atPublic: unknown = JSON.parse(await payloadFor(publicOrigin, build))
			const elsewhere: unknown = JSON.parse(await payloadFor(null, build))

			expect(atPublic).toMatchObject({
				web_push: 8030,
				notification: { navigate: `${publicOrigin}${path}` },
			})
			expect(elsewhere).toMatchObject({ notification: { path } })
			expect(elsewhere).not.toHaveProperty('web_push')
		},
	)

	it('is left to the worker once the public origin has changed', async () => {
		const text = await payloadFor(earlierOrigin)

		expect(JSON.parse(text)).toMatchObject({ notification: { path: '/notes/7' } })
		expect(text).not.toContain('://')
	})
})
