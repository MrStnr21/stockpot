// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import type { Db } from '#/server/db/client'

const lastErase = new WeakMap<Db, Date>()

export function markErased(db: Db, now: Date): void {
	lastErase.set(db, now)
}

/** The date's identity also changes when an erase commits after the clock moved backwards. */
export function lastErasedAt(db: Db): Date | undefined {
	return lastErase.get(db)
}
