// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { createMorningDigestJob } from '#/features/digest/server/morning'
import {
	activeDeeperJobs,
	pendingResearchNoteIds,
	researchedNowNoteIds,
} from '#/features/research/server/pending'
import { readDigestLimit, readTimeZone } from '#/features/settings/server'
import { cardMinutes, digestNotifier, weeklyNotifier } from '#/instance-push'
import type { Db } from '#/server/db/client'
import { instanceDb } from '#/server/db/instance'
import type { JobDefinition, ScheduledRun } from '#/server/jobs/types'

let morningDigestJob: Promise<JobDefinition<ScheduledRun>> | undefined

export function heldNoteIds(db: Db): ReadonlySet<number> {
	const ids = pendingResearchNoteIds(db)

	for (const { noteId } of activeDeeperJobs(db)) {
		ids.add(noteId)
	}

	return ids
}

export async function instanceMorningDigestJob(): Promise<JobDefinition<ScheduledRun>> {
	morningDigestJob ??= instanceDb().then((db) =>
		createMorningDigestJob({
			db,
			limit: () => readDigestLimit(db),
			timeZone: () => readTimeZone(db),
			held: () => heldNoteIds(db),
			researchedNow: () => researchedNowNoteIds(db),
			minutesOf: cardMinutes(db),
			notify: digestNotifier(),
			notifyWeekly: weeklyNotifier(),
		}),
	)

	return morningDigestJob
}
