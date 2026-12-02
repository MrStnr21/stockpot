// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import {
	afterEach,
	beforeEach,
	describe,
	expect,
	it,
	jest,
	mock,
	setSystemTime,
	spyOn,
} from 'bun:test'
import { digestRouteFixture, todayAt, type DigestRouteFixture } from '#tests/setup/digest-routes'

import * as instance from '#/server/db/instance'
import { digests } from '#/server/db/schema/digests'

import { POST } from './opened'

describe('POST /api/digest/:digestId/opened', () => {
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
			path: `${id}/opened`,
			params: { digestId: id },
			anonymous,
		})
	}

	function storedTime() {
		return fixture.db.select({ openedAt: digests.openedAt }).from(digests).get()
	}

	it('answers 401, 400 and 404 without marking the current digest', async () => {
		const anonymous = await send(undefined, true)
		const invalid = await send('-1')
		const missing = await send(String(fixture.digestId + 1))

		expect([anonymous.status, invalid.status, missing.status]).toEqual([401, 400, 404])
		expect(await invalid.json()).toMatchObject({ error: { code: 'invalid_id' } })
		expect(storedTime()).toEqual({ openedAt: null })
	})

	it('answers 204 repeatedly and keeps the time of the first call', async () => {
		const first = await send()
		setSystemTime(new Date('2026-11-19T10:30:00Z'))
		const second = await send()

		expect([first.status, second.status]).toEqual([204, 204])
		expect(storedTime()).toEqual({ openedAt: todayAt })
	})
})
