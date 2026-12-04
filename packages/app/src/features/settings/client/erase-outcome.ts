// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import type { ApiFailure } from './settings-api'

/**
 * How the delete dialog reports a failed erase: one of its "nothing was deleted" messages, or `reload`
 * when the answer does not prove that. A proxy's 502 or 504, an unknown status or code, an unreadable
 * body and a lost connection can all come after the server deleted the data, so the page reloads and
 * shows the real state instead.
 */
export type EraseFailure = 'wrongPassword' | 'throttled' | 'busy' | 'stopping' | 'failed' | 'reload'

export function eraseFailure({ status, code }: Pick<ApiFailure, 'status' | 'code'>): EraseFailure {
	if (status === 403 && code === 'wrong_password') {
		return 'wrongPassword'
	}

	// Sign-in backoff and the rate limiter both refuse before the erase starts.
	if (status === 429) {
		return 'throttled'
	}

	if ((status === 409 && code === 'busy') || (status === 503 && code === 'erasing')) {
		return 'busy'
	}

	if (status === 503 && code === 'stopping') {
		return 'stopping'
	}

	if (status === 500 && code === 'erase_failed') {
		return 'failed'
	}

	return 'reload'
}
