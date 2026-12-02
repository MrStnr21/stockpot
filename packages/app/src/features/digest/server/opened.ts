// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { and, eq, isNull } from 'drizzle-orm'

import type { Db } from '#/server/db/client'
import { digests } from '#/server/db/schema/digests'

export function markOpened(db: Db, digestId: number, now: Date): boolean {
	const found = db
		.update(digests)
		.set({ openedAt: now })
		.where(and(eq(digests.id, digestId), isNull(digests.openedAt)))
		.returning({ id: digests.id })
		.get()

	return (
		found !== undefined ||
		db.select({ id: digests.id }).from(digests).where(eq(digests.id, digestId)).get() !== undefined
	)
}
