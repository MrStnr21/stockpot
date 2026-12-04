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
import { instanceDb } from '#/server/db/instance'
import type { JsonValue } from '#/server/engines/contract'
import { jsonError } from '#/server/http'
import { currentRunner, stopRunner } from '#/server/jobs/runner'
import type { Runner } from '#/server/jobs/types'
import { log } from '#/server/log'
import {
	clearErasePending,
	compactDatabase,
	eraseDatabase,
	eraseFiles,
	type EraseResidue,
} from '#/server/owner-data/erase'
import { markErased } from '#/server/owner-data/erasure'
import { createDataExport, type DataExport } from '#/server/owner-data/export'
import { requestGate } from '#/server/owner-data/gate'
import { importData } from '#/server/owner-data/import'
import { dataFiles, redactedEngines } from '#/server/owner-data/inventory'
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

interface EraseState {
	stopping: boolean
	restarting?: Promise<void>
	/** Assigned in the same tick as the stopping check, so settleErase never misses an erase. */
	active?: Promise<Response>
}

const stoppingError = { code: 'stopping', message: 'The server is stopping. Nothing was deleted.' }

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

// A stopping server exits instead, and its next start runs the jobs.
async function restartRunner(state: EraseState, after?: Runner) {
	await after?.idle()

	if (!state.stopping) {
		await startInstanceRunner({ retryStart: true })
	}
}

function restartAfterIdle(state: EraseState, runner: Runner, path: string) {
	state.restarting = finishStep('restart runner after idle', path, async () =>
		restartRunner(state, runner),
	).then(() => {
		delete state.restarting
	})
}

async function eraseWhileClosed(auth: Auth, state: EraseState) {
	const { dataDir } = config
	const path = join(dataDir, 'stockpot.db')
	const oldRunner = currentRunner()

	if (state.restarting !== undefined) {
		return eraseBusy()
	}

	if (!(await stopRunner())) {
		if (oldRunner !== undefined) {
			restartAfterIdle(state, oldRunner, path)
		}

		return eraseBusy()
	}

	let erased = false
	const residue: EraseResidue[] = []

	try {
		await abortActiveExport()
		const db = await instanceDb()

		// The last check before the delete, and no await follows: a later stop waits for this erase.
		if (state.stopping) {
			return jsonError(503, stoppingError)
		}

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
		// A marker left behind only makes the next start repeat the steps above.
		await finishStep('clear erase marker', path, () => {
			clearErasePending(db)
		})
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

	await finishStep('restart runner', path, async () => restartRunner(state))
	await finishStep('prepare setup', path, () => {
		if (erased) {
			auth.prepareSetupAfterErase()
		} else {
			auth.needsSetup()
		}
	})

	return erased ? { erased, residue } : eraseFailed()
}

async function eraseConfirmed(context: ResolverContext, auth: Auth, state: EraseState) {
	if (!(await requestGate.close({ keep: 1, timeoutMs: 15_000 }))) {
		return state.stopping ? jsonError(503, stoppingError) : eraseBusy()
	}

	let result: Awaited<ReturnType<typeof eraseWhileClosed>>

	try {
		result = await eraseWhileClosed(auth, state)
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

interface InstanceEraser {
	readonly eraseInstance: (context: ResolverContext, password: string) => Promise<Response>
	readonly settleErase: () => Promise<void>
}

export function createInstanceEraser(): InstanceEraser {
	const state: EraseState = { stopping: false }

	async function eraseInstance(context: ResolverContext, password: string) {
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

		if (state.stopping) {
			return jsonError(503, stoppingError)
		}

		if (state.active !== undefined) {
			return eraseBusy()
		}

		state.active = eraseConfirmed(context, auth, state)

		try {
			return await state.active
		} finally {
			delete state.active
		}
	}

	/** Refuses new erases and lets one that already deleted the rows finish before the process exits. */
	async function settleErase() {
		state.stopping = true
		await state.active?.catch(() => null)
	}

	return { eraseInstance, settleErase }
}

export const { eraseInstance, settleErase } = createInstanceEraser()
