// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { $, Glob } from 'bun'
// Bun has no API of its own to flush a directory.
import { open } from 'node:fs/promises'
import { join } from 'node:path'
import { sql } from 'drizzle-orm'

import type { Db } from '#/server/db/client'
import { owner } from '#/server/db/schema/auth'
import { digests } from '#/server/db/schema/digests'
import { log } from '#/server/log'

import { dataFiles, eraseTables, exportedTables, searchTable } from './inventory'

/* "ERAS" in the database header's user_version, which nothing else uses. The delete transaction sets
 * it, so it is on disk exactly when the rows are gone, and it is cleared once the copies and freed
 * pages are gone from the disk too. A process killed in between, or a step that failed, leaves it for
 * the next start to finish. */
export const erasePending = 0x45_52_41_53

export function clearErasePending(db: Db): void {
	db.run(sql`PRAGMA user_version = 0`)
}

/* A digest row alone is not content: the morning job also writes one without notes before setup, and
 * a digest with notes has rows in the other tables. */
const contentTables = [
	owner,
	...Object.values(exportedTables).flatMap(({ table }) => (table === digests ? [] : [table])),
]

function hasContent(db: Db) {
	return contentTables.some((table) => db.all(sql`SELECT 1 FROM ${table} LIMIT 1`).length > 0)
}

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
			tx.run(sql`PRAGMA user_version = ${sql.raw(String(erasePending))}`)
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

function hasErasePending(db: Db) {
	return db.get<{ user_version: number }>(sql`PRAGMA user_version`)?.user_version === erasePending
}

/** True from the delete until a start finishes the erase, or until someone sets the instance up. */
export function isEraseUnfinished(db: Db): boolean {
	return hasErasePending(db) && !hasContent(db)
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

async function flushDirectory(path: string) {
	try {
		await using directory = await open(path, 'r')

		await directory.sync()
	} catch (error) {
		// Without a backup directory there is no removal in it to flush.
		if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
			return
		}

		log.error('Could not flush erased data copies to disk', { path })
		throw new Error('Could not flush erased data copies to disk', { cause: error })
	}
}

/**
 * Removes the data copies and flushes the directories that listed them. Until then a power cut can
 * bring a removed copy back. The flush runs even when nothing was left to remove, as a killed process
 * may have removed the copies without flushing them.
 */
export async function eraseFiles(dataDir: string): Promise<void> {
	const backups = join(dataDir, dataFiles.backupsDirectory)

	try {
		await removeCopies([
			eraseBackups(backups),
			removeCopy(join(dataDir, dataFiles.preMigration)),
			removeCopy(join(dataDir, dataFiles.exportsDirectory), true),
		])
	} finally {
		await removeCopies([flushDirectory(backups), flushDirectory(dataDir)])
	}
}

export type EraseResidue = 'files' | 'database' | 'wal'

/**
 * Releases the freed pages and empties the WAL. Runs after `eraseFiles`: on macOS fsync leaves the
 * removals in the drive's cache, and the checkpoint of the VACUUM, a full fsync there, flushes them.
 */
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

export interface EraseRecovery {
	readonly status: 'none' | 'stale' | 'finished'
	readonly residue: EraseResidue[]
}

function clearMarker(db: Db, path: string) {
	try {
		clearErasePending(db)
		log.info('Cleared the erase marker', { path })
	} catch {
		// The next start sees the marker again and repeats the same steps.
		log.error('Could not clear the erase marker', { path })
	}
}

/** Clears the marker only when no step left residue; otherwise the next start repeats the steps. */
export function settleEraseMarker(db: Db, path: string, residue: readonly EraseResidue[]): void {
	if (residue.length > 0) {
		log.warn('Kept the erase marker, as the erase is incomplete', { path, residue })

		return
	}

	clearMarker(db, path)
}

/**
 * Finishes an erase whose delete committed in a process that then stopped: removes the copies,
 * compacts the database and, once all of that succeeded, clears the marker. Runs at startup before
 * anything writes, and never throws, so the server still starts; each step logs its own failure.
 */
export async function finishInterruptedErase(db: Db, dataDir: string): Promise<EraseRecovery> {
	const path = join(dataDir, 'stockpot.db')
	let content: boolean

	try {
		if (!hasErasePending(db)) {
			return { status: 'none', residue: [] }
		}

		content = hasContent(db)
	} catch {
		log.error('Could not check for an interrupted erase. Nothing was deleted.', { path })

		return { status: 'none', residue: [] }
	}

	if (content) {
		// Only the erase transaction sets the marker, so rows mean someone restored or set up since.
		log.warn('Found an erase marker in a database with content. Nothing was deleted.', { path })
		clearMarker(db, path)

		return { status: 'stale', residue: [] }
	}

	log.info('Finishing an interrupted erase', { path })
	const residue: EraseResidue[] = []

	try {
		await eraseFiles(dataDir)
		log.info('Removed the data copies of the interrupted erase', { path: dataDir })
	} catch {
		residue.push('files')
	}

	const compacted = compactDatabase(db, path, join(dataDir, dataFiles.wal))

	if (compacted.length === 0) {
		log.info('Compacted the database after the interrupted erase', { path })
	}

	residue.push(...compacted)
	settleEraseMarker(db, path, residue)

	return { status: 'finished', residue }
}
