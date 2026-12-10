// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { eq, lt, max } from 'drizzle-orm'

import { listCategories } from '#/features/categories/server'
import {
	createTelegramBot,
	createTelegramClient,
	type CaptureResult,
	type CategoryChoice,
	type CategoryResult,
	type TelegramBot,
	type TelegramCapture,
	type TelegramClient,
	type TelegramPorts,
} from '#/features/integrations/telegram/server'
import { changeNote, createNote, getNote } from '#/features/notes/server'
import { matchHistory } from '#/features/notes/server/history'
import { instanceRepeatSignal } from '#/instance-repeats'
import { hasOwner } from '#/server/auth/owner'
import { config, type Config } from '#/server/config'
import type { Db } from '#/server/db/client'
import { instanceDb } from '#/server/db/instance'
import { categories } from '#/server/db/schema/notes'
import { telegramUpdates } from '#/server/db/schema/telegram'
import { log } from '#/server/log'
import { requestGate } from '#/server/owner-data/gate'

function categoryChoices(db: Db, preferred: number | null) {
	const ownerOrder = listCategories(db)
	const first = ownerOrder.find(({ id }) => id === preferred)
	const ordered = first ? [first, ...ownerOrder.filter(({ id }) => id !== preferred)] : ownerOrder

	return ordered.slice(0, 8).map(({ id, name }) => ({ id, name }))
}

interface SavedCapture {
	readonly result: CaptureResult
	readonly newNoteId?: number
}

function saveCapture(db: Db, { updateId, userId, note }: TelegramCapture): SavedCapture {
	return db.transaction(
		(tx): SavedCapture => {
			const replay = tx
				.select({ updateId: telegramUpdates.updateId })
				.from(telegramUpdates)
				.where(eq(telegramUpdates.updateId, updateId))
				.get()

			if (replay !== undefined) {
				return { result: { outcome: 'duplicate' } }
			}

			// Match history before the new note can become the newest match itself.
			const preferred = matchHistory(db, note.text).at(0)?.categoryId ?? null
			const saved = createNote(db, { ...note, source: 'telegram' })
			tx.insert(telegramUpdates)
				.values({ updateId, userId, noteId: saved.note.id, merged: saved.merged })
				.run()

			if (saved.merged) {
				return { result: { outcome: 'merged' } }
			}

			return {
				result: {
					outcome: 'created',
					categories: categoryChoices(db, preferred),
					preferred,
					truncated: note.truncated,
				},
				newNoteId: saved.note.id,
			}
		},
		{ behavior: 'immediate' },
	)
}

function signalRepeat(noteId: number) {
	// The capture port returns synchronously. Keep the erase gate held for the repeat's writes.
	const release = requestGate.enter()

	if (release !== null) {
		instanceRepeatSignal(noteId)
			.finally(release)
			.catch(() => {
				log.warn('Could not signal a Telegram repeat.')
			})
	}
}

function chooseCategory(db: Db, { updateId, userId, categoryId }: CategoryChoice): CategoryResult {
	return db.transaction(
		(tx): CategoryResult => {
			const capture = tx
				.select({
					userId: telegramUpdates.userId,
					merged: telegramUpdates.merged,
					noteId: telegramUpdates.noteId,
				})
				.from(telegramUpdates)
				.where(eq(telegramUpdates.updateId, updateId))
				.get()

			if (
				capture === undefined ||
				capture.userId !== userId ||
				capture.merged ||
				capture.noteId === null
			) {
				return { outcome: 'expired' }
			}

			if (getNote(db, capture.noteId) === undefined) {
				return { outcome: 'note_deleted' }
			}

			const category = tx
				.select({ name: categories.name })
				.from(categories)
				.where(eq(categories.id, categoryId))
				.get()

			if (category === undefined) {
				return { outcome: 'category_deleted' }
			}

			changeNote(db, capture.noteId, { categoryId })

			return { outcome: 'saved', name: category.name }
		},
		{ behavior: 'immediate' },
	)
}

async function sleep(ms: number, signal: AbortSignal): Promise<void> {
	if (signal.aborted) {
		return
	}

	const { promise, resolve } = Promise.withResolvers<null>()
	const timer = setTimeout(finish, ms)

	function finish() {
		resolve(null)
	}

	signal.addEventListener('abort', finish, { once: true })

	try {
		await promise
	} finally {
		clearTimeout(timer)
		signal.removeEventListener('abort', finish)
	}
}

export function createInstanceTelegramPorts(db: Db): TelegramPorts {
	return {
		hasOwner: () => hasOwner(db),
		enterGate: requestGate.enter,
		lastUpdateId: () =>
			db
				.select({ id: max(telegramUpdates.updateId) })
				.from(telegramUpdates)
				.get()?.id ?? null,
		pruneUpdates(before) {
			db.delete(telegramUpdates)
				.where(lt(telegramUpdates.createdAt, new Date(before)))
				.run()
		},
		capture(update) {
			const { result, newNoteId } = saveCapture(db, update)

			if (newNoteId !== undefined) {
				signalRepeat(newNoteId)
			}

			return result
		},
		chooseCategory: (choice) => chooseCategory(db, choice),
		now: Date.now,
		sleep,
	}
}

interface InstanceTelegram {
	readonly startInstanceTelegram: () => Promise<void>
	readonly stopInstanceTelegram: () => Promise<void>
}

export function createInstanceTelegram(
	{
		telegramBotToken,
		telegramAllowedUsers,
	}: Pick<Config, 'telegramBotToken' | 'telegramAllowedUsers'> = config,
	makeClient: (token: string) => TelegramClient = createTelegramClient,
): InstanceTelegram {
	let bot: Promise<TelegramBot> | undefined

	async function start(token: string) {
		const ports = createInstanceTelegramPorts(await instanceDb())

		const running = createTelegramBot({
			client: makeClient(token),
			ports,
			allowedUsers: telegramAllowedUsers,
		})

		running.start()

		return running
	}

	return {
		async startInstanceTelegram() {
			if (telegramBotToken !== null) {
				bot ??= start(telegramBotToken)

				await bot
			}
		},
		async stopInstanceTelegram() {
			const running = await bot

			await running?.stop()
		},
	}
}

export const { startInstanceTelegram, stopInstanceTelegram } = createInstanceTelegram()
