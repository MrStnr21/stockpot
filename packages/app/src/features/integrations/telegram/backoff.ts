// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import type { Logger } from '#/server/log'

import { TelegramError } from './api'

const minute = 60_000

const hour = 60 * minute

const maxUpdateFailures = 5

interface PollFailure {
	readonly name: string
}

interface PollBackoff {
	readonly reset: () => void
	readonly failure: (error: PollFailure, now: number) => number | null
	readonly resetUpdate: () => void
	readonly skipUpdate: (updateId: number, error: PollFailure) => boolean
}

export function retryDelay(error: TelegramError, maxSeconds: number): number {
	return Math.min(maxSeconds, Math.max(1, error.retryAfter ?? 30)) * 1000
}

export function createBackoff(logger: Logger): PollBackoff {
	let backoff = 1000
	let nextConflictLog = -Infinity
	let failedUpdate: { id: number; attempts: number } | undefined

	function nextDelay() {
		const wait = backoff
		backoff = Math.min(backoff * 2, minute)

		return wait
	}

	function logInternalFailure(name: string) {
		logger.warn('Telegram poll failed', { code: 'internal', name })
	}

	return {
		reset() {
			backoff = 1000
		},
		resetUpdate() {
			failedUpdate = undefined
		},
		skipUpdate(updateId: number, error: PollFailure) {
			if (error instanceof TelegramError) {
				return false
			}

			const attempts = failedUpdate?.id === updateId ? failedUpdate.attempts + 1 : 1
			failedUpdate = { id: updateId, attempts }

			if (attempts < maxUpdateFailures) {
				return false
			}

			logInternalFailure(error.name)
			logger.warn('Telegram update skipped', { outcome: 'internal' })
			backoff = 1000

			return true
		},
		failure(error: PollFailure, now: number): number | null {
			if (!(error instanceof TelegramError)) {
				logInternalFailure(error.name)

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
