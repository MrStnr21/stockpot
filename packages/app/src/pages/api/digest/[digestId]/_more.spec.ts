// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { afterEach, beforeEach, describe, expect, it, jest, mock, spyOn } from 'bun:test'
import { storedBody } from '#tests/factories/card-bodies'
import { digestRowFactory } from '#tests/factories/digests'
import { noteRowFactory } from '#tests/factories/notes'
import { storeCard } from '#tests/setup/deeper'
import { digestRouteFixture, todayAt, type DigestRouteFixture } from '#tests/setup/digest-routes'
import * as v from 'valibot'

import { todayViewSchema } from '#/features/digest/shared/today'
import { t } from '#/lib/i18n'
import * as instance from '#/server/db/instance'

import { POST } from './more'

describe('POST /api/digest/:digestId/more', () => {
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

	async function send(id = String(fixture.digestId), anonymous = false) {
		return fixture.send(POST, {
			method: 'POST',
			path: `${id}/more`,
			params: { digestId: id },
			anonymous,
			locale: 'ru',
		})
	}

	it('answers 401 for an anonymous caller and 400 for an invalid id', async () => {
		const anonymous = await send(undefined, true)
		const invalid = await send('0')

		expect([anonymous.status, invalid.status]).toEqual([401, 400])
		expect(await invalid.json()).toMatchObject({ error: { code: 'invalid_id' } })
	})

	it('answers 409 when a different digest is current', async () => {
		const old = await digestRowFactory.transient({ db: fixture.db }).create({ day: '2026-11-18' })
		const response = await send(String(old.id))

		expect(response.status).toBe(409)
		expect(await response.json()).toMatchObject({ error: { code: 'not_current' } })
	})

	it('returns the refreshed and localized view with the extra card', async () => {
		const { db, noteId } = fixture
		const { id } = await noteRowFactory.transient({ db }).create({ status: 'ready' })

		await storeCard(db, {
			noteId: id,
			depth: 1,
			format: 'technology',
			body: storedBody('technology', 1),
		})

		const response = await send()
		const view = v.parse(todayViewSchema, await response.json())

		expect(response.status).toBe(200)
		expect(view.items.map(({ card }) => card.noteId)).toEqual([noteId, id])
		expect(view.items[1]?.card.block?.heading).toBe(t('ru').card.headingWhatItIs)
		expect(view.tomorrow).toEqual({ count: 0, terms: [] })
	})
})
