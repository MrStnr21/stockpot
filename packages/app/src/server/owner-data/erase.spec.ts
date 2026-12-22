// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { $, file, write } from 'bun'
import { afterEach, beforeEach, describe, expect, it, spyOn } from 'bun:test'
import { join } from 'node:path'
import { faker } from '@faker-js/faker'
import { categoryRowFactory } from '#tests/factories/categories'
import { digestItemRowFactory, digestRowFactory } from '#tests/factories/digests'
import { explanationRowFactory } from '#tests/factories/explanations'
import { engineRunRowFactory, jobRowFactory } from '#tests/factories/jobs'
import { noteRowFactory } from '#tests/factories/notes'
import { subscriptionFactory } from '#tests/factories/push'
import { aliasRowFactory, termRowFactory } from '#tests/factories/terms'
import { setUpInstance } from '#tests/setup/auth'
import { migrationsFolder } from '#tests/setup/db'
import { getTableName } from 'drizzle-orm'

import { openDatabase } from '#/server/db/client'
import { pushKeys, pushSubscriptions } from '#/server/db/schema/push'
import { settings } from '#/server/db/schema/settings'
import { telegramUpdates } from '#/server/db/schema/telegram'
import { log } from '#/server/log'

import {
	clearErasePending,
	compactDatabase,
	eraseDatabase,
	eraseFiles,
	erasePending,
	finishInterruptedErase,
} from './erase'
import { dataFiles, eraseTables, migrationTable, searchTable } from './inventory'

describe('erase data', () => {
	let dataDir: string
	let path: string
	let wal: string
	let store: Awaited<ReturnType<typeof openDatabase>>

	beforeEach(async () => {
		const created = await $`mktemp -d /tmp/stockpot-PUB-6-erase.XXXXXXXX`.text()
		dataDir = created.trim()
		path = join(dataDir, 'stockpot.db')
		wal = join(dataDir, dataFiles.wal)
		store = await openDatabase({ path, migrationsFolder })
	})

	afterEach(async () => {
		store.sqlite.close()
		await $`rm -rf ${dataDir}`.quiet()
	})

	function rows(table: string) {
		return store.sqlite.query(`SELECT * FROM "${table}"`).all()
	}

	function eraseMarker() {
		return store.sqlite.query('PRAGMA user_version').get()
	}

	it('empties every inventory table and search, preserves migrations and releases free pages', async () => {
		const { db, sqlite } = store
		const { auth } = await setUpInstance(db, 'http://localhost:4321')
		auth.devices.create(faker.word.noun())
		const term = await termRowFactory.transient({ db }).create()
		await aliasRowFactory.transient({ db }).create({ termId: term.id })
		const note = await noteRowFactory.transient({ db }).create({ termId: term.id })
		db.insert(telegramUpdates)
			.values({ updateId: 1, userId: 1, noteId: note.id, merged: false })
			.run()
		await explanationRowFactory.transient({ db }).create({ noteId: note.id })
		const digest = await digestRowFactory.transient({ db }).create()
		await digestItemRowFactory
			.transient({ db })
			.create({ digestId: digest.id, noteId: note.id, position: 0 })
		const job = await jobRowFactory.transient({ db }).create()
		await engineRunRowFactory.transient({ db }).create({ jobId: job.id })
		db.insert(settings).values({ key: 'cardLanguage', value: 'en' }).run()
		const { endpoint, keys } = subscriptionFactory.build()
		db.insert(pushSubscriptions)
			.values({ endpoint, ...keys })
			.run()
		db.insert(pushKeys)
			.values({ id: 1, publicKey: keys.p256dh, privateKey: faker.string.alphanumeric(43) })
			.run()
		const tables = [...eraseTables.map((table) => getTableName(table)), searchTable]
		const migrations = rows(migrationTable)

		expect(tables.filter((name) => rows(name).length === 0)).toEqual([])
		eraseDatabase(db, path)

		expect(tables.filter((name) => rows(name).length > 0)).toEqual([])
		expect(db.select().from(telegramUpdates).all()).toEqual([])
		expect(rows(migrationTable)).toEqual(migrations)
		expect(compactDatabase(db, path, wal)).toEqual([])
		expect(sqlite.query('PRAGMA freelist_count').get()).toEqual({ freelist_count: 0 })
		expect(eraseMarker()).toEqual({ user_version: erasePending })
		clearErasePending(db)
		expect(eraseMarker()).toEqual({ user_version: 0 })
	})

	it('leaves the rows and no erase marker when a delete aborts the transaction', async () => {
		const { db, sqlite } = store
		await noteRowFactory.transient({ db }).create()
		sqlite.run(`CREATE TEMP TRIGGER refuse_erase BEFORE DELETE ON notes
			BEGIN SELECT RAISE(ABORT, 'database write refused'); END`)

		expect(() => {
			eraseDatabase(db, path)
		}).toThrow('delete from "notes"')
		expect([rows('notes').length, eraseMarker()]).toEqual([1, { user_version: 0 }])
	})

	it.each([true, false])(
		'removes note and index bytes with VACUUM success %s',
		async (vacuumSucceeds) => {
			const { db, sqlite } = store
			const marker = faker.string.alpha({ length: 36, casing: 'lower' })
			const note = await noteRowFactory.transient({ db }).create({ text: marker })
			await explanationRowFactory
				.transient({ db })
				.create({ noteId: note.id, body: { summary: marker } })
			sqlite.run('PRAGMA secure_delete = OFF')
			sqlite.query('PRAGMA wal_checkpoint(TRUNCATE)').get()
			expect(await file(path).text()).toContain(marker)

			eraseDatabase(db, path)
			const run = spyOn(db, 'run')

			const logged = spyOn(log, 'error').mockImplementation(() => {
				// A failed VACUUM is deliberate.
			})

			if (!vacuumSucceeds) {
				run.mockImplementationOnce(() => {
					throw new Error('VACUUM failed')
				})
			}

			try {
				expect(compactDatabase(db, path, wal)).toEqual(vacuumSucceeds ? [] : ['database'])
				expect(run).toHaveBeenCalledTimes(1)
				expect(logged).toHaveBeenCalledTimes(vacuumSucceeds ? 0 : 1)
				expect(sqlite.query('PRAGMA secure_delete').get()).toEqual({ secure_delete: 0 })
				expect(await file(path).text()).not.toContain(marker)
				expect(await file(wal).text()).not.toContain(marker)
			} finally {
				run.mockRestore()
				logged.mockRestore()
			}
		},
	)

	it('removes only the backup names, migration copy and export snapshots from the inventory', async () => {
		const preserved = [
			'backups/notes.txt',
			'backups/stockpot-other.db',
			'damaged-x/stockpot.db',
			'stockpot.db',
		]

		const removed = [
			'backups/stockpot-2026-12-04.db',
			'backups/stockpot-2026-12-04.db.partial',
			'stockpot.db.pre-migration',
			'exports/export-leftover.db',
		]

		const copies = [...preserved.filter((name) => name !== 'stockpot.db'), ...removed]

		await Promise.all(copies.map(async (name) => write(join(dataDir, name), faker.lorem.word())))
		await eraseFiles(dataDir)

		async function exists(name: string) {
			return file(join(dataDir, name)).exists()
		}

		expect(await Promise.all(preserved.map(async (name) => exists(name)))).toEqual(
			preserved.map(() => true),
		)
		expect(await Promise.all(removed.map(async (name) => exists(name)))).toEqual(
			removed.map(() => false),
		)
	})

	describe('finishInterruptedErase', () => {
		const backup = 'backups/stockpot-2026-01-01.db'

		beforeEach(async () => {
			spyOn(log, 'info').mockImplementation(() => {
				// Recovery reports each step; the specs check the outcome.
			})
			spyOn(log, 'warn').mockImplementation(() => {
				// A stale marker is reported on purpose.
			})
			await write(join(dataDir, backup), faker.lorem.sentence())
		})

		afterEach(() => {
			spyOn(log, 'info').mockRestore()
			spyOn(log, 'warn').mockRestore()
		})

		async function hasBackup() {
			return file(join(dataDir, backup)).exists()
		}

		it('finishes a committed erase: copies gone, free pages released, marker cleared', async () => {
			const { db, sqlite } = store
			await noteRowFactory.transient({ db }).createList(20)
			eraseDatabase(db, path)
			// The morning job writes a digest without notes even before setup.
			await digestRowFactory.transient({ db }).create()
			expect(sqlite.query('PRAGMA freelist_count').get()).not.toEqual({ freelist_count: 0 })

			const recovery = await finishInterruptedErase(db, dataDir)

			expect(recovery).toEqual({ status: 'finished', residue: [] })
			expect([await hasBackup(), eraseMarker()]).toEqual([false, { user_version: 0 }])
			expect(sqlite.query('PRAGMA freelist_count').get()).toEqual({ freelist_count: 0 })
		})

		it('clears a stale marker without deleting anything when content exists', async () => {
			const { db } = store
			eraseDatabase(db, path)
			await categoryRowFactory.transient({ db }).create()

			const recovery = await finishInterruptedErase(db, dataDir)

			expect(recovery).toEqual({ status: 'stale', residue: [] })
			expect([await hasBackup(), rows('categories').length, eraseMarker()]).toEqual([
				true,
				1,
				{ user_version: 0 },
			])
		})

		it('does nothing without a marker, even with notes and no owner', async () => {
			const { db } = store
			await noteRowFactory.transient({ db }).create()

			const recovery = await finishInterruptedErase(db, dataDir)

			expect(recovery).toEqual({ status: 'none', residue: [] })
			expect([await hasBackup(), rows('notes').length]).toEqual([true, 1])
		})

		it('does nothing on a fresh database', async () => {
			const recovery = await finishInterruptedErase(store.db, dataDir)

			expect(recovery).toEqual({ status: 'none', residue: [] })
			expect(await hasBackup()).toBe(true)
		})

		it('reports files when the backup directory is a link, without throwing', async () => {
			const { db } = store
			const elsewhere = join(dataDir, 'elsewhere')
			await $`mv ${join(dataDir, 'backups')} ${elsewhere}`.quiet()
			await $`ln -s ${elsewhere} ${join(dataDir, 'backups')}`.quiet()
			eraseDatabase(db, path)

			const logged = spyOn(log, 'error').mockImplementation(() => {
				// The link is refused on purpose.
			})

			try {
				const recovery = await finishInterruptedErase(db, dataDir)

				expect(recovery).toEqual({ status: 'finished', residue: ['files'] })
				expect([
					await file(join(elsewhere, 'stockpot-2026-01-01.db')).exists(),
					eraseMarker(),
				]).toEqual([true, { user_version: erasePending }])
			} finally {
				logged.mockRestore()
			}
		})
	})
})
