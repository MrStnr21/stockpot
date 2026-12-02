// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import type { Db } from '#/server/db/client'
import type { JobDefinition, ScheduledRun } from '#/server/jobs/types'
import { log } from '#/server/log'

import { archiveByTtl } from './archive'
import { digestNotice, type DigestNotice } from './push'
import { selectDigest } from './select'
import { summaryWeekday, weeklyNotice, weeklySummary, type WeeklyNotice } from './weekly'

interface MorningDigestDependencies {
	readonly db: Db
	readonly limit: () => number
	readonly timeZone: () => string
	readonly held: () => ReadonlySet<number>
	readonly researchedNow: () => ReadonlySet<number>
	readonly minutesOf: (noteId: number) => number | null
	readonly notify: (notice: DigestNotice) => Promise<void>
	readonly notifyWeekly: (notice: WeeklyNotice) => Promise<void>
}

export function createMorningDigestJob({
	db,
	limit,
	timeZone,
	held,
	researchedNow,
	minutesOf,
	notify,
	notifyWeekly,
}: MorningDigestDependencies): JobDefinition<ScheduledRun> {
	return {
		kind: 'morning-digest',
		async run({ day }) {
			const tz = timeZone()

			try {
				const { unread, unseen, deadlines } = archiveByTtl(db, { day, timeZone: tz, held })

				log.info('Archived by TTL', { day, unread, unseen, deadlines })
			} catch {
				log.warn('Could not archive by TTL', { day })
			}

			const selection = selectDigest(db, {
				day,
				now: new Date(),
				limit: limit(),
				timeZone: tz,
				researchedNow: researchedNow(),
			})

			log.info('Selected the morning digest', {
				day,
				notes: selection.noteIds.length,
				carriedOver: selection.carriedOver.length,
				created: selection.created,
			})

			if (selection.created && selection.noteIds.length > 0) {
				try {
					await notify(digestNotice(db, selection.noteIds, minutesOf))
				} catch {
					log.warn('Could not send the morning digest push', { day })
				}
			}

			if (selection.created && Temporal.PlainDate.from(day).dayOfWeek === summaryWeekday) {
				try {
					const summary = weeklySummary(db, { day, timeZone: tz, today: day })
					log.info('Counted the week', {
						day,
						added: summary.added,
						read: summary.read,
						kept: summary.kept,
						unread: summary.archived.unread,
						unseen: summary.archived.unseen,
						repeats: summary.repeats.length,
					})

					const notice = weeklyNotice(summary)

					if (notice !== null) {
						await notifyWeekly(notice)
					}
				} catch {
					log.warn('Could not send the weekly summary', { day })
				}
			}
		},
	}
}
