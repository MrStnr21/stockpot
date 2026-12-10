// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import type { TelegramNote } from './message'

export interface TelegramCategory {
	readonly id: number
	readonly name: string
}

export interface TelegramCapture {
	readonly updateId: number
	readonly userId: number
	readonly note: TelegramNote
}

export type CaptureResult =
	| {
			readonly outcome: 'created'
			readonly categories: readonly TelegramCategory[]
			readonly preferred: number | null
			readonly truncated?: boolean
	  }
	| { readonly outcome: 'merged' | 'duplicate' }

export interface CategoryChoice {
	readonly updateId: number
	readonly userId: number
	readonly categoryId: number
}

export type CategoryResult =
	| { readonly outcome: 'saved'; readonly name: string }
	| { readonly outcome: 'expired' | 'note_deleted' | 'category_deleted' }

export interface TelegramPorts {
	readonly hasOwner: () => boolean
	readonly enterGate: () => (() => void) | null
	readonly lastUpdateId: () => number | null
	readonly pruneUpdates: (before: number) => void
	readonly capture: (update: TelegramCapture) => CaptureResult
	readonly chooseCategory: (choice: CategoryChoice) => CategoryResult
	readonly now: () => number
	/** Wait at most this long and settle promptly when the signal is aborted. */
	readonly sleep: (ms: number, signal: AbortSignal) => Promise<void>
}

export function withOwnerGate<T>(ports: TelegramPorts, operation: () => T): T | 'gate' | 'owner' {
	const release = ports.enterGate()

	if (!release) {
		return 'gate'
	}

	try {
		return ports.hasOwner() ? operation() : 'owner'
	} finally {
		release()
	}
}
