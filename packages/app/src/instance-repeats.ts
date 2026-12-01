// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { signalRepeat, type RepeatSignal } from '#/features/digest/server/repeats'
import { instanceDeeper } from '#/instance'
import { instanceDb } from '#/server/db/instance'

export async function instanceRepeatSignal(noteId: number): Promise<RepeatSignal> {
	return signalRepeat(
		{
			db: await instanceDb(),
			async deeper(id) {
				const { outcome } = await instanceDeeper(id, { now: false })

				return outcome
			},
		},
		noteId,
	)
}
