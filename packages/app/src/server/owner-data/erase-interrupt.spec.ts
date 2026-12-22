// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { $, argv, file, spawn, write } from 'bun'
import { afterEach, beforeEach, describe, expect, it, spyOn } from 'bun:test'
import { join } from 'node:path'
import { faker } from '@faker-js/faker'
import { noteRowFactory } from '#tests/factories/notes'
import { migrationsFolder } from '#tests/setup/db'
import type { EraseStage } from '#tests/setup/erase-stage'

import { openDatabase } from '#/server/db/client'
import { log } from '#/server/log'

import { erasePending, finishInterruptedErase } from './erase'
import { dataFiles } from './inventory'

const stageProcess = join(import.meta.dir, '../../../tests/setup/erase-stage.ts')

describe('finishInterruptedErase after a killed erase', () => {
	const backup = 'backups/stockpot-2026-01-01.db'
	let dataDir: string
	let path: string
	let secret: string

	beforeEach(async () => {
		const created = await $`mktemp -d /tmp/stockpot-PUB-6-interrupt.XXXXXXXX`.text()
		dataDir = created.trim()
		path = join(dataDir, 'stockpot.db')
		secret = faker.string.alpha({ length: 36, casing: 'lower' })
		const { db, sqlite } = await openDatabase({ path, migrationsFolder })
		await noteRowFactory.transient({ db }).createList(50)
		await noteRowFactory.transient({ db }).create({ text: secret })
		sqlite.query('PRAGMA wal_checkpoint(TRUNCATE)').get()
		sqlite.close()
		await write(join(dataDir, backup), secret)
		spyOn(log, 'info').mockImplementation(() => {
			// Recovery reports each step; the specs check the outcome.
		})
	})

	afterEach(async () => {
		spyOn(log, 'info').mockRestore()
		await $`rm -rf ${dataDir}`.quiet()
	})

	async function killAt(stage: EraseStage) {
		const child = spawn([argv[0] ?? 'bun', stageProcess, dataDir, stage], { stdout: 'pipe' })
		const decoder = new TextDecoder()
		let printed = ''

		try {
			for await (const chunk of child.stdout) {
				printed += decoder.decode(chunk, { stream: true })

				if (printed.includes(`${stage}\n`)) {
					break
				}
			}
		} finally {
			child.kill('SIGKILL')
			await child.exited
		}

		expect(printed).toBe(`${stage}\n`)
	}

	async function recover() {
		const store = await openDatabase({ path, migrationsFolder })

		try {
			const recovery = await finishInterruptedErase(store.db, dataDir)
			const marker = store.sqlite.query('PRAGMA user_version').get()
			const notes = store.sqlite.query('SELECT count(*) AS count FROM notes').get()

			return { recovery, marker, notes }
		} finally {
			store.sqlite.close()
		}
	}

	async function bytesOf(name: string) {
		const copy = file(join(dataDir, name))

		return (await copy.exists()) ? copy.text() : ''
	}

	async function leftBehind() {
		const [hasBackup, database, wal] = await Promise.all([
			file(join(dataDir, backup)).exists(),
			bytesOf('stockpot.db'),
			bytesOf(dataFiles.wal),
		])

		return [hasBackup, database.includes(secret), wal.includes(secret)]
	}

	it('keeps the rows and the backup when killed inside the transaction', async () => {
		await killAt('mid-transaction')

		expect(await recover()).toEqual({
			recovery: { status: 'none', residue: [] },
			marker: { user_version: 0 },
			notes: { count: 51 },
		})
		expect(await file(join(dataDir, backup)).exists()).toBe(true)
	})

	const finished = {
		recovery: { status: 'finished' as const, residue: [] },
		marker: { user_version: 0 },
		notes: { count: 0 },
	}

	it('finishes the erase when killed after the delete committed', async () => {
		await killAt('committed')
		expect(await leftBehind()).toEqual([true, true, false])

		expect(await recover()).toEqual(finished)
		expect(await leftBehind()).toEqual([false, false, false])
	})

	it('keeps the marker until a start flushes the removed copies to disk', async () => {
		await killAt('committed')

		const logged = spyOn(log, 'error').mockImplementation(() => {
			// The flush fails on purpose.
		})

		spyOn(log, 'warn').mockImplementation(() => {
			// The kept marker is reported on purpose.
		})

		try {
			// The copies can still be removed, but the directory cannot be opened to flush it.
			await $`chmod 300 ${dataDir}`.quiet()

			expect(await recover()).toEqual({
				recovery: { status: 'finished', residue: ['files'] },
				marker: { user_version: erasePending },
				notes: { count: 0 },
			})
			expect(logged.mock.calls).toEqual([
				['Could not flush erased data copies to disk', { path: dataDir }],
			])
		} finally {
			await $`chmod 700 ${dataDir}`.quiet()
			logged.mockRestore()
			spyOn(log, 'warn').mockRestore()
		}

		expect(await leftBehind()).toEqual([false, false, false])
		expect(await recover()).toEqual(finished)
	})

	it('clears the marker when killed after VACUUM', async () => {
		await killAt('vacuumed')
		expect(await leftBehind()).toEqual([false, false, false])

		expect(await recover()).toEqual(finished)
		expect(await leftBehind()).toEqual([false, false, false])
	})
})
