// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import * as v from 'valibot'

import { settingsPatchSchema } from '#/features/settings/server'
import { config } from '#/server/config'
import { createDataExport, type DataExport } from '#/server/data/export'
import { importData } from '#/server/data/import'
import { redactedEngines } from '#/server/data/inventory'
import { instanceDb } from '#/server/db/instance'
import type { JsonValue } from '#/server/engines/contract'
import { log } from '#/server/log'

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
	const download = await activeExport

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
