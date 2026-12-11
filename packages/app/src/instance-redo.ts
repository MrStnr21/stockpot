// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { requestRedo, type RedoResult } from '#/features/research/server/deeper'
import { instanceDeeperJob } from '#/instance'
import { instanceDb } from '#/server/db/instance'
import { HttpError } from '#/server/http'
import { currentRunner } from '#/server/jobs/runner'

export async function instanceRedo(noteId: number, depth: 2 | 3): Promise<RedoResult> {
	const [db, job] = await Promise.all([instanceDb(), instanceDeeperJob()])
	const runner = currentRunner()

	if (runner === undefined) {
		throw new HttpError(503, {
			code: 'jobs_unavailable',
			message: 'The job runner is not running. Try again in a moment.',
		})
	}

	return requestRedo(
		{
			db,
			enqueue: (payload, priority) => {
				runner.enqueue(job, payload, { priority, runAt: new Date() })
			},
		},
		noteId,
		depth,
	)
}
