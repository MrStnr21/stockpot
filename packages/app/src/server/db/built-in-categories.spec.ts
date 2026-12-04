// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { describe, expect, it } from 'bun:test'
import { setUpInstance } from '#tests/setup/auth'
import { createTestDb, type TestDb } from '#tests/setup/db'

import { categories } from './schema/notes'

function builtIns(db: TestDb) {
	const { name, format, icon, color, position, instructions } = categories

	return db
		.select({ name, format, icon, color, position, instructions })
		.from(categories)
		.orderBy(position)
		.all()
}

describe('built-in categories', () => {
	it('leaves fresh categories alone and recreates the migration rows on setup after erase', async () => {
		const fresh = await createTestDb()
		const erased = await createTestDb()

		try {
			const rows = fresh.db.select().from(categories).orderBy(categories.position).all()
			erased.db.delete(categories).run()
			const publicOrigin = 'http://localhost:4321'
			await setUpInstance(fresh.db, publicOrigin)
			await setUpInstance(erased.db, publicOrigin)

			expect(rows).toHaveLength(6)
			expect(fresh.db.select().from(categories).orderBy(categories.position).all()).toEqual(rows)
			expect(builtIns(erased.db)).toEqual(builtIns(fresh.db))
		} finally {
			fresh.sqlite.close()
			erased.sqlite.close()
		}
	})
})
