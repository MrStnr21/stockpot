// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { join } from 'node:path'

import { readBatchTime, readDigestTime, readTimeZone } from '#/features/settings/server'
import { instanceBatchJob, instanceDeeperJob, instanceResearchJob } from '#/instance'
import { instanceMorningDigestJob } from '#/instance-morning'
import { config } from '#/server/config'
import { instanceDb } from '#/server/db/instance'
import { createBackupJob } from '#/server/jobs/backup'
import { startRunner } from '#/server/jobs/runner'
import type { Runner } from '#/server/jobs/types'
import { dataFiles } from '#/server/owner-data/inventory'

/** An entry module can hand the runner the features' jobs. */
export async function startInstanceRunner({ retryStart = false } = {}): Promise<Runner> {
	const db = await instanceDb()

	return startRunner({
		db,
		jobs: [await instanceResearchJob(), await instanceDeeperJob()],
		schedules: [
			{ job: await instanceBatchJob(), at: () => readBatchTime(db) },
			// Hours before the nightly batch, while the queue is idle.
			{
				job: createBackupJob({
					db,
					directory: join(config.dataDir, dataFiles.backupsDirectory),
					keep: 14,
				}),
				at: '03:00',
			},
			// The remaining batch research must not delay the digest.
			{ job: await instanceMorningDigestJob(), at: () => readDigestTime(db), priority: 'now' },
		],
		timeZone: () => readTimeZone(db),
		retryStart,
	})
}
