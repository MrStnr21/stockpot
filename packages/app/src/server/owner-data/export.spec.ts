// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { $, file, Glob, write } from 'bun'
import type { Database } from 'bun:sqlite'
import { afterEach, beforeEach, describe, expect, it, jest, spyOn } from 'bun:test'
import { join } from 'node:path'
import { faker } from '@faker-js/faker'
import { noteRowFactory } from '#tests/factories/notes'
import { createTestDb, type TestDb } from '#tests/setup/db'
import { sql } from 'drizzle-orm'
import * as v from 'valibot'

import { notes } from '#/server/db/schema/notes'
import { log } from '#/server/log'

import { clearExportSnapshots, createDataExport } from './export'

const noteRow = v.object({ id: v.number(), text: v.string() })

const tables = v.object({ notes: v.array(noteRow) })

const notesInExport = v.object({ tables })

describe('createDataExport', () => {
	let dataDir: string
	let sqlite: Database
	let db: TestDb

	beforeEach(async () => {
		const created = await $`mktemp -d /tmp/stockpot-PUB-6-export.XXXXXXXX`.text()

		dataDir = created.trim()
		;({ sqlite, db } = await createTestDb())
	})

	afterEach(async () => {
		sqlite.close()
		await $`rm -rf ${dataDir}`.quiet()
	})

	function snapshots() {
		return [...new Glob('*').scanSync({ cwd: join(dataDir, 'exports'), absolute: true, dot: true })]
	}

	it('streams all pages from one snapshot and removes it at end', async () => {
		const saved = Array.from({ length: 401 }, (_, id) => ({
			...noteRowFactory.build(),
			id: id - 1,
		}))

		db.transaction((tx) => {
			for (const note of saved) {
				tx.insert(notes).values(note).run()
			}
		})

		const download = await createDataExport({ db, dataDir })
		const path = v.parse(v.string(), snapshots()[0])

		const [snapshot, directory] = await Promise.all([
			file(path).stat(),
			file(join(dataDir, 'exports')).stat(),
		])

		expect([snapshot.mode % 0o1000, directory.mode % 0o1000]).toEqual([0o600, 0o700])

		await noteRowFactory.transient({ db }).create()
		let yielded = false
		// oxlint-disable-next-line no-undef -- Bun implements the setImmediate global.
		setImmediate(() => {
			yielded = true
		})

		const checked = download.body.pipeThrough(
			new TransformStream<Uint8Array, Uint8Array>({
				transform(chunk, controller) {
					expect(yielded).toBe(true)
					controller.enqueue(chunk)
				},
			}),
		)

		const bytes = await new Response(checked).text()
		const document = v.parse(notesInExport, JSON.parse(bytes))

		expect(document.tables.notes).toEqual(saved.map(({ id, text }) => ({ id, text })))
		expect(snapshots()).toEqual([])
	})

	it('omits engine keys even when a stored JSON object repeats a property', async () => {
		const first = faker.string.alphanumeric(32)
		const second = faker.string.alphanumeric(32)
		const raw = `{"gemini":{"apiKey":"${first}","apiKey":"${second}","models":{}}}`

		db.run(sql`insert into settings (key, value) values ('engines', ${raw})`)

		const download = await createDataExport({ db, dataDir })
		const bytes = await new Response(download.body).text()

		expect(bytes).toContain('"gemini":{"models":{}}')
		expect(bytes).not.toContain('apiKey')
		expect(bytes).not.toContain(first)
		expect(bytes).not.toContain(second)
	})

	it('removes the snapshot after reader cancellation', async () => {
		const download = await createDataExport({ db, dataDir })
		const reader = download.body.getReader()

		expect(snapshots()).toHaveLength(1)
		await reader.read()
		await reader.cancel()

		expect(snapshots()).toEqual([])
	})

	it('errors a partially read stream on abort and waits for snapshot removal', async () => {
		const download = await createDataExport({ db, dataDir })
		const reader = download.body.getReader()

		await reader.read()
		await download.abort()

		await expect(reader.read()).rejects.toThrow('The data export was interrupted.')
		expect(snapshots()).toEqual([])
	})

	it('expires an unread export after 15 minutes', async () => {
		jest.useFakeTimers()

		try {
			const download = await createDataExport({ db, dataDir })

			jest.advanceTimersByTime(15 * 60 * 1000)
			await download.finished

			await expect(download.body.getReader().read()).rejects.toThrow(
				'The data export was interrupted.',
			)
			expect(snapshots()).toEqual([])
		} finally {
			jest.useRealTimers()
		}
	})

	it('removes the snapshot if a row cannot be streamed', async () => {
		const logged = spyOn(log, 'error').mockImplementation(() => {
			// The malformed row is expected.
		})

		try {
			db.run(sql`insert into settings (key, value) values ('engines', '{invalid')`)

			const download = await createDataExport({ db, dataDir })
			const downloadBody = new Response(download.body).text()

			await expect(downloadBody).rejects.toThrow('The data export was interrupted.')
			await download.finished

			expect(snapshots()).toEqual([])
			expect(logged).toHaveBeenCalledTimes(1)
		} finally {
			logged.mockRestore()
		}
	})

	it('removes a partial snapshot when the copy fails', async () => {
		const run = spyOn(db, 'run').mockImplementation((query) => {
			run.mockRestore()
			db.run(query)
			throw new Error('Copy interrupted')
		})

		const restoring = createDataExport({ db, dataDir })

		await expect(restoring).rejects.toThrow('Copy interrupted')
		await restoring.catch(() => null)
		expect(snapshots()).toEqual([])
	})

	it('clears snapshots left by a stopped process', async () => {
		const directory = join(dataDir, 'exports')

		await $`mkdir ${directory}`.quiet()
		await write(join(directory, 'export-0-leftover.db'), '')
		await write(join(dataDir, 'stockpot.db'), '')
		await clearExportSnapshots(dataDir)

		expect(await file(directory).exists()).toBe(false)
		expect(await file(join(dataDir, 'stockpot.db')).exists()).toBe(true)
	})

	it('logs a startup cleanup failure and continues when an export directory is read-only', async () => {
		const directory = join(dataDir, 'exports')
		const blocked = join(directory, 'read-only')

		await $`mkdir -p ${blocked}`.quiet()
		await write(join(blocked, 'export-0-leftover.db'), '')

		const logged = spyOn(log, 'error').mockImplementation(() => {
			// The cleanup failure is expected.
		})

		try {
			await $`chmod 500 ${blocked}`.quiet()
			await clearExportSnapshots(dataDir)

			expect(logged).toHaveBeenCalledWith('Could not clear export snapshots', { path: directory })
		} finally {
			logged.mockRestore()
			await $`chmod 700 ${blocked}`.quiet()
		}
	})
})
