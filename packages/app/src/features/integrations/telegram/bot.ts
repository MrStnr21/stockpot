// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import * as v from 'valibot'

import { log, type Logger } from '#/server/log'

import { TelegramError, type TelegramClient } from './api'
import { createBackoff } from './backoff'
import { createUpdateHandler } from './handlers'
import { withOwnerGate, type TelegramPorts } from './ports'
import { authorizeUpdate, updateEnvelope } from './schemas'

const minute = 60_000

const hour = 60 * minute

const retention = 48 * hour

const stopTimeout = 5000

export interface TelegramBot {
	readonly start: () => void
	readonly stop: () => Promise<void>
}

interface BotOptions {
	readonly client: TelegramClient
	readonly ports: TelegramPorts
	readonly allowedUsers: readonly number[]
	readonly logger?: Logger
}

function parseBatch(batch: readonly unknown[]) {
	const updates = []
	let invalid = 0

	for (const raw of batch) {
		const result = v.safeParse(updateEnvelope, raw)

		if (result.success) {
			updates.push(result.output)
		} else {
			invalid += 1
		}
	}

	updates.sort((left, right) => left.update_id - right.update_id)

	return { updates, invalid }
}

function createPollingState(ports: TelegramPorts, setup: boolean, resetUpdateFailures: () => void) {
	let offset: number | undefined
	let nextPrune = -Infinity
	let offsetExpires = -Infinity

	function forgetOwner() {
		offset = undefined
		nextPrune = -Infinity
		offsetExpires = -Infinity
		resetUpdateFailures()
	}

	function preparePoll(now: number): number {
		if (!ports.hasOwner()) {
			forgetOwner()

			return minute
		}

		if (now >= offsetExpires) {
			offset = undefined
		}

		if (setup || now < nextPrune) {
			return 0
		}

		const initial = nextPrune === -Infinity

		const last = withOwnerGate(ports, () => {
			ports.pruneUpdates(now - retention)

			return initial ? ports.lastUpdateId() : null
		})

		if (last === 'gate') {
			return 5000
		}

		if (last === 'owner') {
			forgetOwner()

			return minute
		}

		nextPrune = now + hour

		if (last !== null) {
			offset = last + 1
			offsetExpires = now + retention
		}

		return 0
	}

	return {
		preparePoll,
		forgetOwner,
		offset: () => offset,
		advance(updateId: number, polledAt: number) {
			resetUpdateFailures()
			offset = Math.max(offset ?? 0, updateId + 1)
			/* Telegram can pick a lower id after a week without updates. Retire the
			 * in-memory offset well before then, after pending updates have expired. */
			offsetExpires = polledAt + retention
		},
	}
}

function createPoller(
	{ client, ports, allowedUsers, logger = log }: BotOptions,
	signal: AbortSignal,
) {
	const allowed = new Set(allowedUsers)
	const setup = allowed.size === 0
	const handleUpdate = createUpdateHandler({ client, ports, logger, signal, setup })
	const retry = createBackoff(logger)
	const state = createPollingState(ports, setup, retry.resetUpdate)

	function stopped() {
		return signal.aborted
	}

	async function processBatch(batch: readonly unknown[], polledAt: number) {
		const { updates, invalid } = parseBatch(batch)
		let count = invalid
		let reason = invalid > 0 ? 'invalid' : undefined

		try {
			for (const update of updates) {
				if (stopped()) {
					break
				}

				const authorized = authorizeUpdate(update, allowed)

				if (authorized.kind === 'drop') {
					count += 1
					reason ??= authorized.reason
					state.advance(update.update_id, polledAt)
					continue
				}

				let result

				try {
					// oxlint-disable-next-line eslint/no-await-in-loop -- Acknowledge updates in order after processing.
					result = await handleUpdate(update.update_id, authorized)
				} catch (error) {
					const failure = error instanceof Error ? error : { name: 'unknown' }

					if (stopped() || !retry.skipUpdate(update.update_id, failure)) {
						throw error
					}

					state.advance(update.update_id, polledAt)
					continue
				}

				if ('wait' in result) {
					return result
				}

				logger.info('Telegram update', { kind: authorized.kind, outcome: result.handled })
				state.advance(update.update_id, polledAt)
			}
		} finally {
			if (count > 0) {
				logger.info('Telegram updates dropped', { count, reason })
			}
		}

		if (updates.length === 0 && invalid > 0) {
			throw new TelegramError('getUpdates', 'invalid')
		}

		return { wait: 0 }
	}

	async function pollOnce(): Promise<number> {
		const now = ports.now()
		const wait = state.preparePoll(now)

		if (wait > 0) {
			return wait
		}

		const batch = await client.getUpdates(state.offset(), signal)

		if (stopped()) {
			return 0
		}

		const result = await processBatch(batch, now)

		if (result.noOwner === true) {
			state.forgetOwner()
		}

		retry.reset()

		return result.wait
	}

	return async function poll() {
		logger.info('Telegram bot started', { allowedUsers: allowed.size })

		if (setup) {
			logger.warn('The Telegram bot has no allowed users; it only tells senders their own id.')
		}

		while (!stopped()) {
			let wait: number | null

			try {
				// oxlint-disable-next-line eslint/no-await-in-loop -- Only one long poll may be active.
				wait = await pollOnce()
			} catch (error) {
				if (stopped()) {
					return
				}

				wait = retry.failure(error instanceof Error ? error : { name: 'unknown' }, ports.now())
			}

			if (wait === null || stopped()) {
				return
			}

			if (wait > 0) {
				// oxlint-disable-next-line eslint/no-await-in-loop -- Back off before the next poll.
				await ports.sleep(wait, signal)
			}
		}
	}
}

export function createTelegramBot(options: BotOptions): TelegramBot {
	const { ports, logger = log } = options
	const controller = new AbortController()
	let running: Promise<void> | undefined
	let stopping: Promise<void> | undefined

	async function waitForStop(done: Promise<void>) {
		controller.abort()
		const timer = new AbortController()

		try {
			const finished = await Promise.race([
				done.then(() => true),
				ports.sleep(stopTimeout, timer.signal).then(() => false),
			])

			if (!finished) {
				logger.warn('Telegram bot did not stop within five seconds.')
			}
		} finally {
			timer.abort()
		}
	}

	return {
		start() {
			running ??= createPoller(options, controller.signal)().catch(() => {
				if (!controller.signal.aborted) {
					logger.error('Telegram bot stopped unexpectedly.')
				}
			})
		},
		async stop() {
			if (running) {
				stopping ??= waitForStop(running)
				await stopping
			}
		},
	}
}
