// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import type { Task } from './contract'

const prefix = 'No engine is configured for '

/** No configured engine is on a call's path: none is set up, or the saved order leaves them all out. */
export class NoEngineError extends Error {
	public override readonly name = 'NoEngineError'

	public constructor(task: Task) {
		super(`${prefix}${task}. Set one up on the Engines page in Settings.`)
	}
}

/** Whether a stored job error is this one; rows stored before this class match too. */
export function isNoEngineMessage(text: string | null): boolean {
	return text?.startsWith(prefix) === true
}
