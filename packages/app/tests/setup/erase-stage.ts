// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

/*
 * A process for erase-interrupt.spec.ts: erases the database in the data directory it is given, runs
 * the erase's steps up to a stage, prints the stage and holds there, so the spec can kill it at that
 * point. It holds with a blocking sleep, because at `mid-transaction` the transaction is still open
 * inside a synchronous callback. The sleep ends by itself if the spec never kills it.
 */
import { argv, sleepSync, stdout, write } from 'bun'
import { join } from 'node:path'

import { openDatabase } from '#/server/db/client'
import { compactDatabase, eraseDatabase, eraseFiles } from '#/server/owner-data/erase'
import { dataFiles } from '#/server/owner-data/inventory'

import { migrationsFolder } from './db'

export const eraseStages = ['mid-transaction', 'committed', 'vacuumed'] as const

export type EraseStage = (typeof eraseStages)[number]

function holdAt(stage: EraseStage) {
	write(stdout, `${stage}\n`).catch(() => null)
	sleepSync(60_000)
}

async function eraseUpTo(dataDir: string, stage: EraseStage) {
	const path = join(dataDir, 'stockpot.db')
	const { db } = await openDatabase({ path, migrationsFolder })

	if (stage === 'mid-transaction') {
		const transaction = db.transaction.bind(db)

		// Every delete and the marker are written, but the transaction never commits.
		Object.assign(db, {
			transaction: (run: Parameters<typeof transaction>[0]) =>
				transaction((tx) => {
					const result = run(tx)

					holdAt(stage)

					return result
				}),
		})
	}

	eraseDatabase(db, path)

	if (stage === 'committed') {
		holdAt(stage)
	}

	await eraseFiles(dataDir)
	compactDatabase(db, path, join(dataDir, dataFiles.wal))
	holdAt('vacuumed')
}

if (import.meta.main) {
	const [dataDir = '', stage] = argv.slice(2)
	const known = eraseStages.find((name) => name === stage)

	if (dataDir === '' || known === undefined) {
		throw new Error(`Usage: bun erase-stage.ts <data directory> <${eraseStages.join(' | ')}>`)
	}

	await eraseUpTo(dataDir, known)
}
