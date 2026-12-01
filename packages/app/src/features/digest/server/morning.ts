// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import type { Db } from '#/server/db/client'
import type { JobDefinition, ScheduledRun } from '#/server/jobs/types'
import { log } from '#/server/log'

import { selectDigest } from './select'

interface MorningDigestDependencies {
	readonly db: Db
	readonly limit: () => number
	readonly timeZone: () => string
	readonly researchedNow: () => ReadonlySet<number>
}

export function createMorningDigestJob({
	db,
	limit,
	timeZone,
	researchedNow,
}: MorningDigestDependencies): JobDefinition<ScheduledRun> {
	return {
		kind: 'morning-digest',
		async run({ day }) {
			const selection = selectDigest(db, {
				day,
				now: new Date(),
				limit: limit(),
				timeZone: timeZone(),
				researchedNow: researchedNow(),
			})

			log.info('Selected the morning digest', {
				day,
				notes: selection.noteIds.length,
				carriedOver: selection.carriedOver.length,
				created: selection.created,
			})
		},
	}
}
