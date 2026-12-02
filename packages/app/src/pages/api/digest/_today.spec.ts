// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { afterEach, beforeEach, describe, expect, it, jest, mock, spyOn } from 'bun:test'
import { digestRouteFixture, todayAt, type DigestRouteFixture } from '#tests/setup/digest-routes'
import * as v from 'valibot'

import { todayViewSchema } from '#/features/digest/shared/today'
import { t } from '#/lib/i18n'
import * as instance from '#/server/db/instance'
import { digests } from '#/server/db/schema/digests'

import { GET } from './today'

describe('GET /api/digest/today', () => {
	let fixture: DigestRouteFixture

	beforeEach(async () => {
		jest.useFakeTimers({ now: todayAt })
		fixture = await digestRouteFixture()
		spyOn(instance, 'instanceDb').mockResolvedValue(fixture.db)
	})

	afterEach(() => {
		mock.restore()
		jest.useRealTimers()
		fixture.sqlite.close()
	})

	it('requires a signed-in owner to read the digest', async () => {
		const response = await fixture.send(GET, { method: 'GET', path: 'today', anonymous: true })

		expect(response.status).toBe(401)
	})

	it('returns a wire-compatible private card and localizes just the heading', async () => {
		const russian = await fixture.send(GET, { method: 'GET', path: 'today', locale: 'ru' })
		const english = await fixture.send(GET, { method: 'GET', path: 'today', locale: 'en' })
		const view = v.parse(todayViewSchema, await russian.json())
		const defaultView = v.parse(todayViewSchema, await english.json())

		expect(russian.status).toBe(200)
		expect(russian.headers.get('cache-control')).toBe('no-store')
		expect(view).toMatchObject({
			digest: { id: fixture.digestId, day: '2026-11-19', isOpened: false },
			items: [
				{
					card: {
						noteId: fixture.noteId,
						isPrivate: true,
						flag: 'draft',
						block: { heading: t('ru').card.headingTranslation },
					},
					action: null,
				},
			],
		})

		const block = view.items[0]?.card.block
		const defaultBlock = defaultView.items[0]?.card.block

		expect(block?.example).toBeString()
		expect(defaultBlock?.heading).toBe(t('en').card.headingTranslation)
		expect([defaultBlock?.text, defaultBlock?.example]).toEqual([block?.text, block?.example])
		expect(fixture.db.select({ openedAt: digests.openedAt }).from(digests).get()).toEqual({
			openedAt: null,
		})
	})
})
