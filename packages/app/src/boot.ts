// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

/*
 * The one module that runs when the built server starts, before it takes a request: the `boot`
 * integration in astro.config.ts imports it from the Node adapter's server entry. Astro loads the
 * middleware and pages only on the first request, so anything that must happen at startup goes here.
 */
import { vapidKeys } from '#/features/push/server/vapid'
import { settleErase } from '#/instance-data'
import { startInstanceRunner } from '#/instance-runner'
import { instanceAuth } from '#/server/auth'
import { config } from '#/server/config'
import { instanceDb } from '#/server/db/instance'
import { stopAgentRuns } from '#/server/engines/agent-cli'
import { stopRunner } from '#/server/jobs/runner'
import { log } from '#/server/log'
import { finishInterruptedErase } from '#/server/owner-data/erase'
import { clearExportSnapshots } from '#/server/owner-data/export'

/* Validates the environment (importing the config stops the process when it is invalid) and opens
 * the database, so a failed migration stops the server too. An erase that a killed process left
 * half done is finished next, before setup, export cleanup, the VAPID keys or the runner can write,
 * so its log comes before the setup code that an instance without an owner prints. */
const db = await instanceDb()

const recovery = await finishInterruptedErase(db, config.dataDir)

if (recovery.status !== 'none') {
	log.info('Checked an interrupted erase', { status: recovery.status, residue: recovery.residue })
}

const auth = await instanceAuth()

auth.needsSetup()

await clearExportSnapshots(config.dataDir)

// Made at startup rather than by the first request that needs them, so a failure stops the server here.
await vapidKeys(db)

await startInstanceRunner()

/* The Node adapter installs no signal handlers, so without these a stop would end the process with
 * a job in hand. The job is requeued on the next start either way; stopping first lets it finish.
 * An erase that has deleted the rows finishes first, so its copies and freed pages go too. */
function exit(code: number) {
	// oxlint-disable-next-line no-undef -- process is a Bun global; docs/guidelines/runtime.md allows process.exit.
	process.exit(code)
}

let isStopping = false

function shutDown(signal: NodeJS.Signals) {
	// A repeated signal must not end the process while an agent is still being stopped.
	if (isStopping) {
		return
	}

	isStopping = true
	log.info(`Received ${signal}, stopping background work`)
	settleErase()
		.then(async () => stopRunner())
		.then(stopAgentRuns)
		.then(
			() => {
				exit(0)
			},
			() => {
				exit(1)
			},
		)
}

for (const signal of ['SIGTERM', 'SIGINT'] as const) {
	// oxlint-disable-next-line no-undef -- process is a Bun global; docs/guidelines/runtime.md allows process.on for shutdown signals.
	process.on(signal, shutDown)
}
