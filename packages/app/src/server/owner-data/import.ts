// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { SQLiteError } from 'bun:sqlite'
import { DrizzleQueryError, getTableName, sql } from 'drizzle-orm'
import type { SQLiteInsertValue, SQLiteTable } from 'drizzle-orm/sqlite-core'
import * as v from 'valibot'

import type { Db } from '#/server/db/client'
import type { JsonValue } from '#/server/engines/contract'

import { exportedTables, exportFormat, exportVersion, timestamp } from './inventory'

const header = v.object({ format: v.literal(exportFormat), version: v.nonOptional(v.unknown()) })

const documentSchema = v.strictObject({
	format: v.literal(exportFormat),
	version: v.literal(exportVersion),
	exportedAt: timestamp,
	tables: v.strictObject({
		categories: v.array(exportedTables.categories.row),
		terms: v.array(exportedTables.terms.row),
		aliases: v.array(exportedTables.aliases.row),
		notes: v.array(exportedTables.notes.row),
		explanations: v.array(exportedTables.explanations.row),
		digests: v.array(exportedTables.digests.row),
		digestItems: v.array(exportedTables.digestItems.row),
		settings: v.array(exportedTables.settings.row),
		engineRuns: v.array(exportedTables.engineRuns.row),
	}),
})

type ImportCode = 'unsupported_version' | 'invalid_document' | 'not_empty' | 'import_failed'

export class ImportError extends Error {
	public override readonly name = 'ImportError'
	public readonly code: ImportCode
	public readonly issues?: readonly string[]

	public constructor(code: ImportCode, issues?: readonly string[]) {
		super(code)
		this.code = code
		this.issues = issues
	}
}

interface ImportOptions {
	readonly checkSetting: (key: string, value: NonNullable<JsonValue>) => boolean
}

type Transaction = Parameters<Parameters<Db['transaction']>[0]>[0]

// Stay below SQLite's 999-variable minimum even for the widest table.
const batchSize = 50

function insertBatches<T extends SQLiteTable>(
	tx: Transaction,
	table: T,
	rows: readonly SQLiteInsertValue<T>[],
) {
	for (let start = 0; start < rows.length; start += batchSize) {
		tx.insert(table)
			.values(rows.slice(start, start + batchSize))
			.run()
	}
}

function checkEmpty(tx: Transaction) {
	const { categories, settings } = exportedTables

	for (const { table } of Object.values(exportedTables)) {
		if (
			table !== categories.table &&
			table !== settings.table &&
			tx
				.select({ row: sql<number>`1` })
				.from(table)
				.limit(1)
				.get() !== undefined
		) {
			throw new ImportError('not_empty', [getTableName(table)])
		}
	}
}

/** Restores owner data into a database with no content, keeping its auth, push and queue state. */
// oxlint-disable-next-line anti-slop/no-unknown-parameters -- The import boundary validates the wire document below.
export function importData(db: Db, document: unknown, { checkSetting }: ImportOptions): void {
	const metadata = v.safeParse(header, document)

	if (metadata.success && metadata.output.version !== exportVersion) {
		throw new ImportError('unsupported_version')
	}

	const parsed = v.safeParse(documentSchema, document)

	if (!parsed.success) {
		// Valibot messages can include an input value. Report paths without any row contents.
		throw new ImportError(
			'invalid_document',
			parsed.issues.map((issue) => v.getDotPath(issue) ?? 'document'),
		)
	}

	const rows = parsed.output.tables

	const settingsIssues = rows.settings.flatMap(({ key, value }, index) =>
		checkSetting(key, value) ? [] : [`tables.settings.${index}.value`],
	)

	if (settingsIssues.length > 0) {
		throw new ImportError('invalid_document', settingsIssues)
	}

	try {
		db.transaction(
			(tx) => {
				const {
					categories,
					terms,
					aliases,
					notes,
					explanations,
					digests,
					digestItems,
					settings,
					engineRuns,
				} = exportedTables

				checkEmpty(tx)
				tx.delete(settings.table).run()
				tx.delete(categories.table).run()

				insertBatches(tx, categories.table, rows.categories)
				insertBatches(tx, terms.table, rows.terms)
				insertBatches(tx, aliases.table, rows.aliases)
				insertBatches(tx, notes.table, rows.notes)
				// SQL NULL and the JSON value null are distinct in this NOT NULL column.
				insertBatches(
					tx,
					explanations.table,
					rows.explanations.map((row) => ({ ...row, body: row.body ?? sql`json('null')` })),
				)
				insertBatches(tx, digests.table, rows.digests)
				insertBatches(tx, digestItems.table, rows.digestItems)
				insertBatches(tx, settings.table, rows.settings)
				// The exported row excludes jobId; SQLite fills the nullable column with NULL.
				insertBatches(tx, engineRuns.table, rows.engineRuns)
			},
			{ behavior: 'immediate' },
		)
	} catch (error) {
		if (error instanceof ImportError) {
			throw error
		}

		const cause = error instanceof DrizzleQueryError ? error.cause : error

		if (cause instanceof SQLiteError && cause.code?.startsWith('SQLITE_CONSTRAINT') === true) {
			throw new ImportError('invalid_document', ['A row violates a database constraint.'])
		}

		throw new ImportError('import_failed')
	}
}
