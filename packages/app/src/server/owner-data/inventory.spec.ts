// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { describe, expect, it } from 'bun:test'
import { createTestDb } from '#tests/setup/db'
import { getColumns, getTableName } from 'drizzle-orm'

import { eraseTables, exportedTables, migrationTable, searchTable } from './inventory'

describe('data inventory', () => {
	it('accounts for every application table in SQLite', async () => {
		const { sqlite } = await createTestDb()

		try {
			const tables = sqlite
				.query<{ name: string }, []>(
					`SELECT name FROM sqlite_schema
					WHERE type = 'table' AND name NOT GLOB 'sqlite_*' AND name NOT GLOB 'note_search_*'
					ORDER BY name`,
				)
				.all()

			expect(tables.map(({ name }) => name)).toEqual(
				[
					...eraseTables.map((table) => getTableName(table)),
					migrationTable,
					searchTable,
				].toSorted(),
			)
		} finally {
			sqlite.close()
		}
	})

	it.each(Object.entries(exportedTables))(
		'covers every exported %s column in schema order',
		(_name, entry) => {
			const excluded = new Set('excluded' in entry ? Object.keys(entry.excluded) : [])

			const names = Object.keys(getColumns(entry.table)).filter((name) => !excluded.has(name))

			expect(Object.keys(entry.columns)).toEqual(names)
			expect(Object.keys(entry.row.entries)).toEqual(names)
		},
	)
})
