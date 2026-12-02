// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { $, nanoseconds } from 'bun'
import { describe, expect, it } from 'bun:test'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { storedBody } from '#tests/factories/card-bodies'
import { digestItemRowFactory, digestRowFactory } from '#tests/factories/digests'
import { explanationRowFactory } from '#tests/factories/explanations'
import { noteRowFactory } from '#tests/factories/notes'
import { migrationsFolder } from '#tests/setup/db'
import { benchCardReader } from '#tests/setup/digest-bench'

import { openDatabase } from '#/server/db/client'

import { readToday } from './today'

describe('readToday on a database file', () => {
	it('reads 50 full cards with a p95 under 50 ms', async () => {
		const folder = join(tmpdir(), `DIG-3-bench-${crypto.randomUUID()}`)
		await $`mkdir -p ${folder}`.quiet()

		const { db, sqlite } = await openDatabase({
			path: join(folder, 'stockpot.db'),
			migrationsFolder,
		})

		try {
			const now = new Date('2026-11-19T08:30:00Z')
			const day = '2026-11-19'
			const digest = await digestRowFactory.transient({ db }).create({ day })
			const rows = await noteRowFactory.transient({ db }).createList(50, { status: 'ready' })

			await Promise.all(
				rows.flatMap(({ id }, position) => [
					digestItemRowFactory
						.transient({ db })
						.create({ digestId: digest.id, noteId: id, position }),
					explanationRowFactory
						.transient({ db })
						.create({ noteId: id, body: storedBody('technology', 1) }),
				]),
			)

			const deps = { db, researchedNow: () => new Set<number>(), cardOf: benchCardReader(db, now) }
			const input = { now, timeZone: 'UTC', digestTime: '08:30', limit: 50 }

			expect(readToday(deps, input).items).toHaveLength(50)

			const times = Array.from({ length: 100 }, () => {
				const start = nanoseconds()
				readToday(deps, input)

				return (nanoseconds() - start) / 1e6
			})

			const p95 = times.toSorted((a, b) => a - b)[94] ?? Number.POSITIVE_INFINITY

			// oxlint-disable-next-line no-console -- This benchmark reports the measured query budget.
			console.info(`Today, 50 cards: p95 ${p95.toFixed(2)} ms`)
			expect(p95).toBeLessThan(50)
		} finally {
			sqlite.close()
			await $`rm -rf ${folder}`.quiet()
		}
	})
})
