// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import type { Database } from 'bun:sqlite'
import { afterEach, beforeEach, describe, expect, it, mock, spyOn, type Mock } from 'bun:test'
import { categoryRowFactory } from '#tests/factories/categories'
import { noteRowFactory } from '#tests/factories/notes'
import { termRowFactory } from '#tests/factories/terms'
import { createTestDb, type TestDb } from '#tests/setup/db'
import { eq } from 'drizzle-orm'

import type { TelegramClient, TelegramPorts } from '#/features/integrations/telegram/server'
import {
	fakeToken,
	ownerId,
	secondUserId,
	updateFactory,
} from '#/features/integrations/telegram/test-factories'
import { deleteNote } from '#/features/notes/server'
import { insertOwner } from '#/server/auth/owner'
import * as instance from '#/server/db/instance'
import { categories, notes, terms } from '#/server/db/schema/notes'
import { telegramUpdates } from '#/server/db/schema/telegram'
import { requestGate } from '#/server/owner-data/gate'

import * as repeats from './instance-repeats'
import { createInstanceTelegram, createInstanceTelegramPorts } from './instance-telegram'

const capture = {
	updateId: 42,
	userId: ownerId,
	note: {
		text: 'A sample note for the capture test.',
		context: 'A sample context.',
		url: 'https://example.com/post',
		source: 'telegram',
		categoryId: null,
		private: false,
		truncated: false,
	},
} as const

describe('Telegram instance', () => {
	let sqlite: Database
	let db: TestDb
	let ports: TelegramPorts
	let repeat: Mock<typeof repeats.instanceRepeatSignal>
	let signalledInTransaction: boolean

	beforeEach(async () => {
		;({ sqlite, db } = await createTestDb())
		ports = createInstanceTelegramPorts(db)
		repeat = spyOn(repeats, 'instanceRepeatSignal').mockImplementation(async (noteId) => {
			signalledInTransaction = sqlite.inTransaction

			return { noteId, earlierId: null, outcome: 'not_repeat' }
		})
	})

	afterEach(() => {
		mock.restore()
		sqlite.close()
	})

	describe('capture', () => {
		it('stores the note and update together and skips a replay', () => {
			expect(ports.capture(capture).outcome).toBe('created')
			expect(
				ports.capture({ ...capture, note: { ...capture.note, text: 'Different text.' } }),
			).toEqual({ outcome: 'duplicate' })

			const saved = db.select().from(notes).all()
			const { source, text, context, url, categoryId } = capture.note
			expect(saved).toMatchObject([{ source, text, context, url, categoryId, isPrivate: false }])
			expect(db.select().from(telegramUpdates).all()).toMatchObject([
				{ updateId: capture.updateId, userId: ownerId, noteId: saved[0].id, merged: false },
			])
			expect(repeat.mock.calls).toEqual([[saved[0].id]])
			expect(signalledInTransaction).toBe(false)
		})

		it('rolls back the new note and term if the update row cannot be written', () => {
			sqlite.run(`CREATE TEMP TRIGGER reject_telegram_update BEFORE INSERT ON telegram_updates
				BEGIN SELECT RAISE(ABORT, 'test refused the update'); END`)

			expect(() =>
				ports.capture({ ...capture, note: { ...capture.note, text: 'orbit' } }),
			).toThrow()
			expect(db.select().from(notes).all()).toEqual([])
			expect(db.select().from(terms).all()).toEqual([])
			expect(repeat).not.toHaveBeenCalled()
		})

		it('tracks a merged capture against the existing note without a keyboard or repeat signal', async () => {
			const term = await termRowFactory.transient({ db }).create({ term: 'orbit' })

			const existing = await noteRowFactory
				.transient({ db })
				.create({ text: term.term, termId: term.id })

			expect(ports.capture({ ...capture, note: { ...capture.note, text: term.term } })).toEqual({
				outcome: 'merged',
			})
			expect(db.select({ id: notes.id }).from(notes).all()).toEqual([{ id: existing.id }])
			expect(db.select().from(telegramUpdates).all()).toMatchObject([
				{ updateId: capture.updateId, userId: ownerId, noteId: existing.id, merged: true },
			])
			expect(repeat).not.toHaveBeenCalled()
		})

		it('puts the history category ahead of the owner order and limits the choices to eight', async () => {
			const factory = categoryRowFactory.transient({ db })
			const preferred = await factory.create({ position: -1 })
			const ownerOrder = await factory.createList(8, { position: -2 })

			const term = await termRowFactory
				.transient({ db })
				.create({ term: 'orbit', categoryId: preferred.id })

			await noteRowFactory.transient({ db }).create({
				text: term.term,
				termId: term.id,
				status: 'read',
				firstShownAt: new Date(),
			})

			expect(ports.capture({ ...capture, note: { ...capture.note, text: term.term } })).toEqual({
				outcome: 'created',
				preferred: preferred.id,
				categories: [preferred, ...ownerOrder.slice(0, 7)].map(({ id, name }) => ({ id, name })),
				truncated: false,
			})
		})
	})

	describe('category choice', () => {
		let noteId: number
		let choice: Parameters<TelegramPorts['chooseCategory']>[0]
		let category: { id: number; name: string }

		beforeEach(async () => {
			category = await categoryRowFactory.transient({ db }).create()
			const note = await noteRowFactory.transient({ db }).create()
			noteId = note.id
			choice = { updateId: capture.updateId, userId: ownerId, categoryId: category.id }
			db.insert(telegramUpdates)
				.values({ updateId: choice.updateId, userId: ownerId, noteId, merged: false })
				.run()
		})

		it('sets the category, including on replay, without adding any update row', () => {
			const before = db.select().from(telegramUpdates).all()
			const saved = { outcome: 'saved', name: category.name } as const
			expect(ports.chooseCategory(choice)).toEqual(saved)
			expect(ports.chooseCategory(choice)).toEqual(saved)
			expect(db.select().from(notes).get()?.categoryId).toBe(choice.categoryId)
			expect(db.select().from(telegramUpdates).all()).toEqual(before)
		})

		it('checks the update user first, then the deleted note before the missing category', () => {
			deleteNote(db, noteId)
			db.delete(categories).where(eq(categories.id, choice.categoryId)).run()

			const otherUser = { ...choice, userId: secondUserId }
			expect(ports.chooseCategory(otherUser)).toEqual({ outcome: 'expired' })
			expect(ports.chooseCategory(choice)).toEqual({ outcome: 'note_deleted' })
		})

		it('refuses a deleted category for a live note', () => {
			db.delete(categories).where(eq(categories.id, choice.categoryId)).run()

			expect(ports.chooseCategory(choice)).toEqual({ outcome: 'category_deleted' })
			expect(db.select().from(notes).where(eq(notes.id, noteId)).get()?.categoryId).toBeNull()
		})

		it.each([
			['a merged capture', () => db.update(telegramUpdates).set({ merged: true }).run()],
			['no note reference', () => db.delete(notes).where(eq(notes.id, noteId)).run()],
		])('expires a button with %s without changing notes', (_label, prepare) => {
			prepare()
			const before = db.select().from(notes).all()
			expect(ports.chooseCategory(choice)).toEqual({ outcome: 'expired' })
			expect(db.select().from(notes).all()).toEqual(before)
		})

		it('expires a pruned button and retains updates at or newer than the 48-hour cutoff', () => {
			const cutoff = Date.parse('2026-12-08T00:00:00Z')

			db.update(telegramUpdates)
				.set({ createdAt: new Date(cutoff - 1) })
				.run()
			db.insert(telegramUpdates)
				.values([
					{ updateId: 40, userId: ownerId, noteId, merged: false, createdAt: new Date(cutoff) },
					{ updateId: 41, userId: ownerId, noteId, merged: false, createdAt: new Date(cutoff + 1) },
				])
				.run()

			ports.pruneUpdates(cutoff)

			expect(ports.chooseCategory(choice)).toEqual({ outcome: 'expired' })
			expect(ports.lastUpdateId()).toBe(41)
			expect(db.select().from(telegramUpdates).all()).toHaveLength(2)
		})
	})

	describe('lifecycle', () => {
		it('does not open the database, fetch or set a timer without a token', async () => {
			const open = spyOn(instance, 'instanceDb').mockResolvedValue(db)

			const request = spyOn(globalThis, 'fetch').mockRejectedValue(
				new Error('Unexpected network request'),
			)

			const timer = spyOn(globalThis, 'setTimeout')

			const disabled = createInstanceTelegram({
				telegramBotToken: null,
				telegramAllowedUsers: [ownerId],
			})

			await disabled.startInstanceTelegram()
			await disabled.stopInstanceTelegram()

			expect(open).not.toHaveBeenCalled()
			expect(request).not.toHaveBeenCalled()
			expect(timer).not.toHaveBeenCalled()
		})

		it('captures a channel forward in one loop and aborts the next poll at shutdown', async () => {
			const open = spyOn(instance, 'instanceDb').mockResolvedValue(db)
			insertOwner(db, 'unused-test-hash')

			const update = updateFactory.build({
				update_id: capture.updateId,
				message: {
					text: capture.note.text,
					forward_origin: {
						type: 'channel',
						message_id: 17,
						chat: { id: -10_012_345, title: 'Sample channel', username: 'sample_channel' },
					},
				},
			})

			const idle = Promise.withResolvers<AbortSignal>()

			const reply = mock(async () => {
				// Let the poller continue as soon as a reply is sent.
			})

			const client = {
				getUpdates: mock<TelegramClient['getUpdates']>(async (offset, signal) => {
					if (offset === undefined) {
						return [update]
					}

					idle.resolve(signal)
					await new Promise((resolve) => {
						signal.addEventListener('abort', resolve, { once: true })
					})

					return []
				}),
				sendMessage: reply,
				answerCallbackQuery: reply,
				editMessageText: reply,
			}

			const enabled = createInstanceTelegram(
				{ telegramBotToken: fakeToken, telegramAllowedUsers: [ownerId] },
				() => client,
			)

			try {
				await Promise.all([enabled.startInstanceTelegram(), enabled.startInstanceTelegram()])
				const pendingPoll = await idle.promise

				expect(await requestGate.close({ keep: 0, timeoutMs: 0 })).toBe(true)
				await enabled.stopInstanceTelegram()
				expect(pendingPoll.aborted).toBe(true)
			} finally {
				requestGate.open()
				await enabled.stopInstanceTelegram()
			}

			expect(open).toHaveBeenCalledTimes(1)
			expect(client.getUpdates.mock.calls.map(([offset]) => offset)).toEqual([
				undefined,
				capture.updateId + 1,
			])
			expect(db.select().from(notes).get()).toMatchObject({
				source: 'telegram',
				text: capture.note.text,
				context: 'Forwarded from Sample channel (@sample_channel)',
				url: 'https://t.me/sample_channel/17',
			})
		})
	})
})
