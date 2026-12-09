// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { $, nanoseconds } from 'bun'
import type { Database } from 'bun:sqlite'
import { afterEach, beforeEach, describe, expect, it, mock, spyOn } from 'bun:test'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { categoryRowFactory } from '#tests/factories/categories'
import { newNoteFactory } from '#tests/factories/notes'
import { signedInInstance, type SignedInInstance } from '#tests/setup/auth'
import { migrationsFolder } from '#tests/setup/db'
import { postShortcut, shortcutTestOrigin } from '#tests/setup/shortcut'

import { openDatabase, type Db } from '#/server/db/client'
import * as instance from '#/server/db/instance'

const saves = 100

describe('Shortcut save requests on a database file', () => {
	let folder: string
	let sqlite: Database
	let db: Db
	let categoryId: number
	let signedIn: SignedInInstance

	beforeEach(async () => {
		folder = join(tmpdir(), `stockpot-shortcut-budget-${crypto.randomUUID()}`)
		await $`mkdir -p ${folder}`.quiet()
		;({ sqlite, db } = await openDatabase({ path: join(folder, 'stockpot.db'), migrationsFolder }))
		const category = await categoryRowFactory.transient({ db }).create()

		categoryId = category.id
		signedIn = signedInInstance(db, shortcutTestOrigin)
		spyOn(instance, 'instanceDb').mockResolvedValue(db)
	})

	afterEach(async () => {
		mock.restore()
		sqlite.close()
		await $`rm -rf ${folder}`.quiet()
	})

	it.each([
		['terms', ''],
		['long selections', 'x'.repeat(300)],
	])('saves %s with a p95 under 50 ms', async (label, prefix) => {
		const times: number[] = []
		const bodies = newNoteFactory.buildList(saves)

		for (const { text, url } of bodies) {
			const body = JSON.stringify({
				v: 1,
				input: prefix + text,
				url,
				step: `save:save:${categoryId}`,
			})

			const start = nanoseconds()

			// oxlint-disable-next-line no-await-in-loop -- Each sample times one save request.
			const response = await postShortcut(signedIn, body)

			times.push((nanoseconds() - start) / 1e6)
			expect(response.status).toBe(200)
		}

		const p95 =
			times.toSorted((a, b) => a - b)[Math.ceil(0.95 * saves) - 1] ?? Number.POSITIVE_INFINITY

		// oxlint-disable-next-line no-console -- This benchmark reports the measured save budget.
		console.info(`Shortcut save, ${saves} ${label}: p95 ${p95.toFixed(2)} ms`)
		expect(p95).toBeLessThan(50)
	})
})
