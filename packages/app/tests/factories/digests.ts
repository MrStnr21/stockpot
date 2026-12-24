// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { faker } from '@faker-js/faker'
import type { DbTransientParams } from '#tests/factories/db'
import { Factory } from 'fishery'

import type { TodayCard } from '#/features/digest/shared/today'
import { digestItems, digests } from '#/server/db/schema/digests'

/** A digest with a unique day; `create()` inserts it into the spec's database. */
export const digestRowFactory = Factory.define<
	typeof digests.$inferInsert,
	DbTransientParams,
	typeof digests.$inferSelect
>(({ onCreate, sequence, transientParams }) => {
	onCreate((digest) => {
		if (transientParams.db === undefined) {
			throw new Error('Pass the database: digestRowFactory.transient({ db }).create()')
		}

		return transientParams.db.insert(digests).values(digest).returning().get()
	})

	return { day: Temporal.PlainDate.from('2000-01-01').add({ days: sequence }).toString() }
})

/** Pass the digest id, note id and position for the item. */
export const digestItemRowFactory = Factory.define<
	typeof digestItems.$inferInsert,
	DbTransientParams,
	typeof digestItems.$inferSelect
>(({ onCreate, params, transientParams }) => {
	onCreate((item) => {
		if (transientParams.db === undefined) {
			throw new Error('Pass the database: digestItemRowFactory.transient({ db }).create()')
		}

		return transientParams.db.insert(digestItems).values(item).returning().get()
	})

	const { digestId, noteId, position } = params

	if (digestId === undefined || noteId === undefined || position === undefined) {
		throw new Error('Pass the digestId, noteId and position to digestItemRowFactory')
	}

	return { digestId, noteId, position }
})

/** Compact card fields supplied by a digest spec's card reader. */
export const todayCardFactory = Factory.define<Omit<TodayCard, 'reason'>>(({ sequence }) => ({
	noteId: sequence,
	title: faker.word.noun(),
	isPrivate: false,
	category: null,
	flag: null,
	minutes: 1,
	sense: null,
	block: null,
	canGoDeeper: false,
}))
