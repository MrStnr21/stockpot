// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import type { Database } from 'bun:sqlite'
import { afterEach, beforeEach, describe, expect, it, setSystemTime } from 'bun:test'
import { noteRowFactory } from '#tests/factories/notes'
import { createTestDb, type TestDb } from '#tests/setup/db'

import { weeklySummary, weekOf } from './weekly'

describe('weekOf', () => {
	it.each(['16', '17', '18', '19', '20', '21', '22'])('maps November %s to ISO week 47', (date) => {
		expect(weekOf(`2026-11-${date}`, 'UTC')).toEqual({
			monday: '2026-11-16',
			sunday: '2026-11-22',
			from: new Date('2026-11-16T00:00:00Z'),
			to: new Date('2026-11-23T00:00:00Z'),
			week: 47,
		})
	})

	it('keeps the previous ISO year for a Sunday in early January', () => {
		expect(weekOf('2027-01-03', 'UTC')).toMatchObject({
			monday: '2026-12-28',
			sunday: '2027-01-03',
			week: 53,
		})
	})

	it.each([
		['2027-03-28', ['2027-03-21T23:00:00Z', '2027-03-28T22:00:00Z'], 167],
		['2026-10-25', ['2026-10-18T22:00:00Z', '2026-10-25T23:00:00Z'], 169],
	] as const)('uses local midnight across a DST transition on %s', (day, [from, to], hours) => {
		const range = weekOf(day, 'Europe/Berlin')

		expect(range).toMatchObject({ from: new Date(from), to: new Date(to) })
		expect((range.to.getTime() - range.from.getTime()) / 3_600_000).toBe(hours)
	})

	describe('weeklySummary using the local instants', () => {
		let sqlite: Database
		let db: TestDb

		beforeEach(async () => {
			setSystemTime(new Date('2027-03-29T00:00:00Z'))
			;({ sqlite, db } = await createTestDb())
		})

		afterEach(() => {
			sqlite.close()
			setSystemTime()
		})

		it('assigns a late Sunday UTC note to the next week in Tokyo', async () => {
			const createdAt = new Date('2026-11-22T16:00:00Z')
			const day = '2026-11-22'
			await noteRowFactory.transient({ db }).create({ createdAt, updatedAt: createdAt })

			expect(weeklySummary(db, { day, timeZone: 'UTC', today: day }).added).toBe(1)
			expect(weeklySummary(db, { day, timeZone: 'Asia/Tokyo', today: day }).added).toBe(0)
		})

		it('puts notes around the shorter DST week boundary in different weeks', async () => {
			const day = '2027-03-28'
			const factory = noteRowFactory.transient({ db })

			await Promise.all(
				['21', '22'].map(async (hour) => {
					const createdAt = new Date(`2027-03-28T${hour}:30:00Z`)

					return factory.create({ createdAt, updatedAt: createdAt })
				}),
			)

			expect(weeklySummary(db, { day, timeZone: 'Europe/Berlin', today: day }).added).toBe(1)
		})
	})
})
