// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import type { Logger } from '#/server/log'

import { TelegramError } from './api'

const minute = 60_000

const hour = 60 * minute

interface PollFailure {
	readonly name: string
}

interface PollBackoff {
	readonly reset: () => void
	readonly failure: (error: PollFailure, now: number) => number | null
}

export function retryDelay(error: TelegramError, maxSeconds: number): number {
	return Math.min(maxSeconds, Math.max(1, error.retryAfter ?? 30)) * 1000
}

export function createBackoff(logger: Logger): PollBackoff {
	let backoff = 1000
	let nextConflictLog = -Infinity

	function nextDelay() {
		const wait = backoff
		backoff = Math.min(backoff * 2, minute)

		return wait
	}

	return {
		reset() {
			backoff = 1000
		},
		failure(error: PollFailure, now: number): number | null {
			if (!(error instanceof TelegramError)) {
				logger.warn('Telegram poll failed', { code: 'internal', name: error.name })

				return nextDelay()
			}

			const status = error.status ?? 0

			switch (status) {
				case 401:
				case 404: {
					logger.error('Telegram refused the bot token; the bot is stopped until restart.')

					return null
				}

				case 409: {
					if (now >= nextConflictLog) {
						nextConflictLog = now + hour
						logger.warn(
							"Another client is reading this bot's updates, or a webhook is set; stockpot keeps retrying.",
						)
					}

					return minute
				}

				case 429: {
					return retryDelay(error, 3600)
				}

				default: {
					logger.warn('Telegram poll failed', { method: error.method, status, code: error.code })

					return nextDelay()
				}
			}
		},
	}
}
