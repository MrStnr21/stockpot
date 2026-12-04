// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { $, Glob } from 'bun'
import { join } from 'node:path'
import { sql } from 'drizzle-orm'

import type { Db } from '#/server/db/client'
import { log } from '#/server/log'

import { dataFiles, eraseTables, searchTable } from './inventory'

export function eraseDatabase(db: Db, path: string): void {
	const previous = db.get<{ secure_delete: number }>(sql`PRAGMA secure_delete`)

	db.run(sql`PRAGMA secure_delete = ON`)

	try {
		db.transaction((tx) => {
			for (const table of eraseTables) {
				tx.delete(table).run()
			}

			tx.run(sql`DELETE FROM ${sql.identifier(searchTable)}`)
			// Discard the FTS segments, which can still contain deleted terms until they are merged.
			tx.run(
				sql`INSERT INTO ${sql.identifier(searchTable)} (${sql.identifier(searchTable)}) VALUES ('rebuild')`,
			)
		})
	} finally {
		try {
			db.run(sql`PRAGMA secure_delete = ${sql.raw(String(previous?.secure_delete ?? 0))}`)
		} catch {
			// Restoring the connection setting cannot change whether the transaction committed.
			log.error('Could not restore secure_delete after erase', { path })
		}
	}
}

async function removeCopy(path: string, recursive = false) {
	try {
		await $`rm ${recursive ? '-rf' : '-f'} ${path}`.quiet()
	} catch {
		log.error('Could not erase a data copy', { path })
		throw new Error('Could not erase a data copy')
	}
}

async function eraseBackups(path: string) {
	let backups: string[]

	try {
		// A link may point to copies outside the instance's data directory.
		const link = await $`test -L ${path}`.quiet().nothrow()

		if (link.exitCode === 0) {
			throw new Error('The backup directory is a symbolic link')
		}

		backups = await Array.fromAsync(
			new Glob('stockpot-*.db*').scan({ cwd: path, onlyFiles: false }),
		)
	} catch (error) {
		if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
			return
		}

		log.error('Could not list data backups for erase', { path })
		throw new Error('Could not list data backups for erase', { cause: error })
	}

	await removeCopies(
		backups
			.filter((name) => dataFiles.backupName.test(name))
			.map(async (name) => removeCopy(join(path, name))),
	)
}

async function removeCopies(copies: Promise<void>[]) {
	const results = await Promise.allSettled(copies)

	if (results.some(({ status }) => status === 'rejected')) {
		throw new Error('Some data copies could not be erased')
	}
}

export async function eraseFiles(dataDir: string): Promise<void> {
	await removeCopies([
		eraseBackups(join(dataDir, dataFiles.backupsDirectory)),
		removeCopy(join(dataDir, dataFiles.preMigration)),
		removeCopy(join(dataDir, dataFiles.exportsDirectory), true),
	])
}

export type EraseResidue = 'files' | 'database' | 'wal'

export function compactDatabase(db: Db, path: string, walPath: string): EraseResidue[] {
	const residue: EraseResidue[] = []

	try {
		db.run(sql`VACUUM`)
	} catch {
		residue.push('database')
		log.error('VACUUM failed after erase', { path })
	}

	try {
		if (db.get<{ busy: number }>(sql`PRAGMA wal_checkpoint(TRUNCATE)`)?.busy === 0) {
			return residue
		}

		log.warn('WAL checkpoint stayed busy after erase', { path: walPath })
	} catch {
		log.error('WAL checkpoint failed after erase', { path: walPath })
	}

	residue.push('wal')

	return residue
}
