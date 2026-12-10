// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { createLogger } from '#/server/log'

import type { AnswerCallback, EditMessage, SendMessage, TelegramClient } from './api'
import { createTelegramBot, type TelegramBot } from './bot'
import type {
	CaptureResult,
	CategoryChoice,
	CategoryResult,
	TelegramCapture,
	TelegramPorts,
} from './ports'
import { ownerId } from './test-factories'

interface PollStep {
	readonly updates?: readonly unknown[]
	readonly getUpdates?: (offset: number | undefined) => readonly unknown[]
	readonly error?: Error
	readonly advance?: number
	readonly clearOwner?: boolean
}

interface HarnessOptions {
	readonly allowedUsers?: readonly number[]
	readonly lastUpdateId?: number | null
	readonly hasOwner?: boolean
	readonly enterGate?: () => (() => void) | null
	readonly capture?: (update: TelegramCapture) => CaptureResult
	readonly chooseCategory?: (choice: CategoryChoice) => CategoryResult
	readonly onReply?: (signal: AbortSignal) => Promise<void>
	readonly holdWait?: boolean
	readonly ignorePollAbort?: boolean
	readonly stopTimeout?: boolean
}

interface Harness extends TelegramBot {
	readonly idle: Promise<null>
	readonly finished: Promise<null>
	readonly waiting: Promise<number>
	readonly releasePoll: () => void
	readonly exits: Promise<null>
	readonly offsets: readonly (number | undefined)[]
	readonly calls: readonly string[]
	readonly captures: readonly TelegramCapture[]
	readonly choices: readonly CategoryChoice[]
	readonly sleeps: readonly number[]
	readonly prunes: readonly number[]
	readonly pollSignals: readonly AbortSignal[]
	readonly sends: readonly SendMessage[]
	readonly answers: readonly AnswerCallback[]
	readonly edits: readonly EditMessage[]
	readonly lines: readonly string[]
	readonly run: () => Promise<void>
}

async function waitForAbort(signal: AbortSignal): Promise<void> {
	return new Promise((resolve) => {
		if (signal.aborted) {
			resolve()

			return
		}

		signal.addEventListener(
			'abort',
			() => {
				resolve()
			},
			{ once: true },
		)
	})
}

function makePorts(options: HarnessOptions, calls: string[]) {
	let now = 0
	let ownerCleared = false
	const prunes: number[] = []
	const captures: TelegramCapture[] = []
	const choices: CategoryChoice[] = []
	const sleeps: number[] = []
	const waiting = Promise.withResolvers<number>()
	let stopping = false

	const ports: TelegramPorts = {
		hasOwner() {
			calls.push('hasOwner')

			return !ownerCleared && (options.hasOwner ?? true)
		},
		enterGate() {
			calls.push('enterGate')

			return options.enterGate === undefined
				? () => {
						calls.push('releaseGate')
					}
				: options.enterGate()
		},
		lastUpdateId() {
			calls.push('lastUpdateId')

			return options.lastUpdateId ?? null
		},
		pruneUpdates(before) {
			calls.push('pruneUpdates')
			prunes.push(before)
		},
		capture(update) {
			calls.push('capture')
			captures.push(update)

			return options.capture?.(update) ?? { outcome: 'created', categories: [], preferred: null }
		},
		chooseCategory(choice) {
			calls.push('chooseCategory')
			choices.push(choice)

			return options.chooseCategory?.(choice) ?? { outcome: 'expired' }
		},
		now() {
			calls.push('now')

			return now
		},
		async sleep(ms, signal) {
			calls.push('sleep')
			sleeps.push(ms)

			if (stopping && ms === 5000 && signal !== pollSignal) {
				if (options.stopTimeout !== true) {
					await waitForAbort(signal)
				}

				return
			}

			waiting.resolve(ms)

			if (options.holdWait === true) {
				await waitForAbort(signal)
			}

			now += ms
		},
	}

	let pollSignal: AbortSignal | undefined

	return {
		ports,
		waiting: waiting.promise,
		stop() {
			stopping = true
		},
		prunes,
		captures,
		choices,
		sleeps,
		rememberPollSignal(signal: AbortSignal) {
			pollSignal = signal
		},
		deliver(step: PollStep) {
			now += step.advance ?? 0

			if (step.clearOwner === true) {
				ownerCleared = true
			}
		},
	}
}

export function botHarness(polls: readonly PollStep[], options: HarnessOptions = {}): Harness {
	const idle = Promise.withResolvers<null>()
	const finished = Promise.withResolvers<null>()
	const release = Promise.withResolvers<null>()
	const exits = Promise.withResolvers<null>()
	const calls: string[] = []
	const offsets: (number | undefined)[] = []
	const pollSignals: AbortSignal[] = []
	const sends: SendMessage[] = []
	const answers: AnswerCallback[] = []
	const edits: EditMessage[] = []
	const lines: string[] = []
	const store = makePorts(options, calls)

	const logger = createLogger((level, line) => {
		lines.push(line)

		if (line.includes('Telegram updates dropped')) {
			calls.push('dropped')
		}

		if (level === 'error') {
			exits.resolve(null)
		}
	})

	const client: TelegramClient = {
		async getUpdates(offset, signal) {
			calls.push('getUpdates')
			const poll = polls.at(offsets.length)
			offsets.push(offset)
			pollSignals.push(signal)
			store.rememberPollSignal(signal)

			if (!poll) {
				idle.resolve(null)

				await (options.ignorePollAbort === true ? release.promise : waitForAbort(signal))

				finished.resolve(null)

				return []
			}

			if (poll.error) {
				throw poll.error
			}

			store.deliver(poll)
			calls.push('delivered')

			return poll.getUpdates?.(offset) ?? poll.updates ?? []
		},
		async sendMessage(request, signal) {
			calls.push('sendMessage')
			sends.push(request)
			await options.onReply?.(signal)
		},
		async answerCallbackQuery(request, signal) {
			calls.push('answerCallbackQuery')
			answers.push(request)
			await options.onReply?.(signal)
		},
		async editMessageText(request, signal) {
			calls.push('editMessageText')
			edits.push(request)
			await options.onReply?.(signal)
		},
	}

	const bot = createTelegramBot({
		client,
		ports: store.ports,
		allowedUsers: options.allowedUsers ?? [ownerId],
		logger,
	})

	async function stop() {
		store.stop()
		await bot.stop()
	}

	return {
		start: bot.start,
		stop,
		releasePoll: () => {
			release.resolve(null)
		},
		waiting: store.waiting,
		idle: idle.promise,
		finished: finished.promise,
		exits: exits.promise,
		offsets,
		pollSignals,
		sends,
		answers,
		edits,
		lines,
		calls,
		prunes: store.prunes,
		captures: store.captures,
		choices: store.choices,
		sleeps: store.sleeps,
		async run() {
			bot.start()

			try {
				await Promise.race([idle.promise, exits.promise])
			} finally {
				await stop()
			}
		},
	}
}
