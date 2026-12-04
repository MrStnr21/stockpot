// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { join } from 'node:path'
import * as v from 'valibot'

import { clearReportedCards } from '#/features/research/server/card-view'
import { settingsPatchSchema } from '#/features/settings/server'
import {
	abortInstanceSuggestions,
	forgetInstanceSuggester,
	instanceProgressBoard,
} from '#/instance'
import { forgetInstanceEngines } from '#/instance-engines'
import { forgetInstancePushSender } from '#/instance-push'
import { startInstanceRunner } from '#/instance-runner'
import { instanceAuth, type Auth } from '#/server/auth'
import { config } from '#/server/config'
import { compactDatabase, eraseDatabase, eraseFiles, type EraseResidue } from '#/server/data/erase'
import { markErased } from '#/server/data/erasure'
import { createDataExport, type DataExport } from '#/server/data/export'
import { requestGate } from '#/server/data/gate'
import { importData } from '#/server/data/import'
import { dataFiles, redactedEngines } from '#/server/data/inventory'
import { instanceDb } from '#/server/db/instance'
import type { JsonValue } from '#/server/engines/contract'
import { jsonError } from '#/server/http'
import { currentRunner, stopRunner } from '#/server/jobs/runner'
import type { Runner } from '#/server/jobs/types'
import { log } from '#/server/log'
import type { ResolverContext } from '#/server/policy'

type ExportResult =
	| { readonly status: 'ready'; readonly download: DataExport }
	| { readonly status: 'running' | 'failed' }

let activeExport: Promise<DataExport> | undefined

async function prepareExport(signal: AbortSignal) {
	return createDataExport({ db: await instanceDb(), dataDir: config.dataDir, signal })
}

export async function exportInstanceData(signal: AbortSignal): Promise<ExportResult> {
	if (activeExport !== undefined) {
		return { status: 'running' }
	}

	const preparing = prepareExport(signal)

	activeExport = preparing

	try {
		const download = await preparing

		download.finished
			.then(() => {
				activeExport = undefined
			})
			.catch(() => null)

		return { status: 'ready', download }
	} catch (error) {
		activeExport = undefined
		log.error('Could not prepare a data export', {
			errorType: error instanceof Error ? error.name : 'unknown',
		})

		return { status: 'failed' }
	}
}

/** Waits for an export still being prepared, then fails its stream and removes the snapshot. */
export async function abortActiveExport(): Promise<void> {
	// Failed preparation already attempts to clean up its file and never opens a download.
	const download = await activeExport?.catch(() => null)

	await download?.abort()
}

function checkSetting(key: string, value: NonNullable<JsonValue>) {
	const parsed = v.safeParse(settingsPatchSchema, { [key]: value })

	if (!parsed.success || !Object.hasOwn(parsed.output, key)) {
		return false
	}

	return redactedEngines.every((name) => parsed.output.engines?.[name]?.apiKey === undefined)
}

/** Imports v1 owner data using the same section validation as runtime settings. */
// oxlint-disable-next-line anti-slop/no-unknown-parameters -- importData validates documents passed to this entry point.
export async function importInstanceData(document: unknown): Promise<void> {
	importData(await instanceDb(), document, { checkSetting })
}

let restarting: Promise<void> | undefined

function eraseBusy() {
	return jsonError(409, { code: 'busy', message: 'The instance is busy. Try again later.' })
}

function eraseFailed() {
	return jsonError(500, { code: 'erase_failed', message: 'Could not erase the data.' })
}

async function finishStep(
	step: string,
	path: string,
	finish: () => void | Promise<void>,
): Promise<boolean> {
	try {
		await finish()

		return true
	} catch {
		log.error('An erase step failed', { step, path })

		return false
	}
}

function restartAfterIdle(runner: Runner, path: string) {
	restarting = finishStep('restart runner after idle', path, async () => {
		await runner.idle()
		await startInstanceRunner({ retryStart: true })
	}).then(() => {
		restarting = undefined
	})
}

async function eraseWhileClosed(auth: Auth) {
	const { dataDir } = config
	const path = join(dataDir, 'stockpot.db')
	const oldRunner = currentRunner()

	if (restarting !== undefined) {
		return eraseBusy()
	}

	if (!(await stopRunner())) {
		if (oldRunner !== undefined) {
			restartAfterIdle(oldRunner, path)
		}

		return eraseBusy()
	}

	let erased = false
	const residue: EraseResidue[] = []

	try {
		await abortActiveExport()
		const db = await instanceDb()

		eraseDatabase(db, path)
		erased = true

		await Promise.all([
			finishStep('mark erased', path, () => {
				markErased(db, new Date())
			}),
			finishStep('abort suggestions', path, abortInstanceSuggestions),
		])

		if (!(await finishStep('erase files', dataDir, async () => eraseFiles(dataDir)))) {
			residue.push('files')
		}

		residue.push(...compactDatabase(db, path, join(dataDir, dataFiles.wal)))
	} catch {
		log.error('Could not complete the data erase', { path })
	}

	if (erased) {
		await Promise.all([
			finishStep('forget suggestions', path, forgetInstanceSuggester),
			finishStep('forget push sender', path, forgetInstancePushSender),
			finishStep('forget engines', path, forgetInstanceEngines),
			finishStep('clear research progress', path, instanceProgressBoard.clearAll),
			finishStep('clear reported cards', path, clearReportedCards),
		])
	}

	await finishStep('restart runner', path, async () => {
		await startInstanceRunner({ retryStart: true })
	})
	await finishStep('prepare setup', path, () => {
		if (erased) {
			auth.prepareSetupAfterErase()
		} else {
			auth.needsSetup()
		}
	})

	return erased ? { erased, residue } : eraseFailed()
}

export async function eraseInstance(context: ResolverContext, password: string): Promise<Response> {
	const auth = await instanceAuth()
	const confirmation = await auth.confirmPassword(context.cookies, password)

	if (confirmation.status === 'wrong_password') {
		return jsonError(403, { code: 'wrong_password', message: 'The password is wrong.' })
	}

	if (confirmation.status === 'throttled') {
		const response = jsonError(429, { code: 'throttled', message: 'Try again later.' })

		response.headers.set('retry-after', String(confirmation.retryAfter))

		return response
	}

	if (!(await requestGate.close({ keep: 1, timeoutMs: 15_000 }))) {
		return eraseBusy()
	}

	let result: Awaited<ReturnType<typeof eraseWhileClosed>>

	try {
		result = await eraseWhileClosed(auth)
	} finally {
		requestGate.open()
	}

	if (result instanceof Response) {
		return result
	}

	await finishStep('sign out', join(config.dataDir, 'stockpot.db'), () => {
		auth.signOut(context)
	})

	return Response.json(result)
}
