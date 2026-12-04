// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { $ } from 'bun'
import { Database } from 'bun:sqlite'
import { join } from 'node:path'
import { sql } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/bun-sqlite'

import type { Db } from '#/server/db/client'
import { log } from '#/server/log'

import {
	dataFiles,
	exportedTables,
	exportFormat,
	exportVersion,
	redactEngineKeys,
} from './inventory'

const pageSize = 200

const lifetimeMs = 15 * 60 * 1000

const rowid = sql`rowid`

const textRowid = sql<string>`cast(${rowid} as text)`

const encoder = new TextEncoder()

interface ExportOptions {
	readonly db: Db
	readonly dataDir: string
	readonly signal?: AbortSignal
}

export interface DataExport {
	readonly exportedAt: string
	readonly body: ReadableStream<Uint8Array>
	/** Settles after the stream has stopped and file cleanup has been attempted. */
	readonly finished: Promise<null>
	/** Fails the download and waits for the connection and file to be released. */
	readonly abort: () => Promise<void>
}

function* documentChunks(db: Db, exportedAt: string) {
	yield `{"format":"${exportFormat}","version":${exportVersion},"exportedAt":"${exportedAt}","tables":{`

	let tableSeparator = ''

	for (const [name, { table, columns }] of Object.entries(exportedTables)) {
		yield `${tableSeparator}"${name}":[`
		tableSeparator = ','
		let after: string | undefined

		for (;;) {
			// Keep the rowid exact even if it is outside JavaScript's safe integer range.
			const page = db
				.select({ cursor: textRowid, row: columns })
				.from(table)
				.where(after === undefined ? undefined : sql`${rowid} > cast(${after} as integer)`)
				.orderBy(rowid)
				.limit(pageSize)
				.all()

			const last = page.at(-1)

			if (last === undefined) {
				break
			}

			const lines = page
				.map(({ row }) => {
					if ('value' in row && row.key === 'engines') {
						row.value = redactEngineKeys(row.value)
					}

					return JSON.stringify(row)
				})
				.join(',\n')

			yield `${after === undefined ? '\n' : ',\n'}${lines}`
			after = last.cursor

			if (page.length < pageSize) {
				break
			}
		}

		yield after === undefined ? ']' : '\n]'
	}
}

async function removeSnapshot(path: string) {
	try {
		await $`rm -f ${path}`.quiet()
	} catch (error) {
		log.error('Could not remove an export snapshot', { path })

		throw error
	}
}

/** Tries to remove downloads interrupted by process exit before accepting requests. */
export async function clearExportSnapshots(dataDir: string): Promise<void> {
	const path = join(dataDir, dataFiles.exportsDirectory)

	try {
		await $`rm -rf ${path}`.quiet()
	} catch {
		log.error('Could not clear export snapshots', { path })
	}
}

interface Snapshot {
	readonly sqlite: Database
	readonly path: string
	readonly startedAt: Date
}

function streamSnapshot({ sqlite, path, startedAt }: Snapshot, signal?: AbortSignal): DataExport {
	const exportedAt = startedAt.toISOString()
	const chunks = documentChunks(drizzle({ client: sqlite }), exportedAt)
	const { promise: finished, resolve: resolveFinished } = Promise.withResolvers<null>()
	let streamController: ReadableStreamDefaultController<Uint8Array> | undefined
	let ended = false
	let cleanup: Promise<void> | undefined

	async function releaseSnapshot() {
		clearTimeout(timer)
		signal?.removeEventListener('abort', disconnect)
		chunks.return()

		try {
			sqlite.close()
		} finally {
			await removeSnapshot(path)
		}
	}

	async function finish() {
		cleanup ??= releaseSnapshot()

		return cleanup
	}

	async function stop() {
		ended = true

		try {
			await finish()
		} finally {
			resolveFinished(null)
		}
	}

	async function abort() {
		if (!ended) {
			streamController?.error(new Error('The data export was interrupted.'))
		}

		await stop()
	}

	function hasEnded(): boolean {
		return ended
	}

	function disconnect() {
		// The cleanup failure is already logged and there is nobody to report it to.
		abort().catch(() => null)
	}

	const timer = setTimeout(disconnect, Math.max(0, startedAt.valueOf() + lifetimeMs - Date.now()))

	timer.unref()

	const body = new ReadableStream<Uint8Array>(
		{
			start(controller) {
				streamController = controller
			},
			async pull(controller) {
				await new Promise<void>((resolve) => {
					// oxlint-disable-next-line no-undef -- Bun implements the setImmediate global.
					setImmediate(resolve)
				})

				if (hasEnded()) {
					return
				}

				try {
					const chunk = chunks.next()

					if (chunk.done !== true) {
						controller.enqueue(encoder.encode(chunk.value))

						return
					}

					await finish()

					if (!ended) {
						controller.enqueue(encoder.encode('}}\n'))
						controller.close()
						ended = true
					}

					resolveFinished(null)
				} catch {
					log.error('Could not stream an export snapshot', { path })
					await abort()
				}
			},
			cancel: stop,
		},
		{ highWaterMark: 0 },
	)

	signal?.addEventListener('abort', disconnect, { once: true })

	return { exportedAt, body, finished, abort }
}

/** Copies the database once, then streams pages from that private, read-only copy. */
export async function createDataExport({
	db,
	dataDir,
	signal,
}: ExportOptions): Promise<DataExport> {
	const startedAt = new Date()
	const directory = join(dataDir, dataFiles.exportsDirectory)
	const path = join(directory, `export-${startedAt.valueOf()}-${crypto.randomUUID()}.db`)
	let sqlite: Database | undefined

	try {
		signal?.throwIfAborted()
		await $`mkdir -p ${directory} && chmod 700 ${directory}`.quiet()
		signal?.throwIfAborted()

		db.run(sql`VACUUM INTO ${path}`)
		await $`chmod 600 ${path}`.quiet()
		signal?.throwIfAborted()

		sqlite = new Database(path, { readonly: true, strict: true })

		return streamSnapshot({ sqlite, path, startedAt }, signal)
	} catch (error) {
		try {
			sqlite?.close()
		} finally {
			await removeSnapshot(path)
		}

		throw error
	}
}
