// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import type { Database } from 'bun:sqlite'
import { afterEach, beforeEach, describe, expect, it, jest } from 'bun:test'
import { digestItemRowFactory, digestRowFactory } from '#tests/factories/digests'
import { explanationRowFactory } from '#tests/factories/explanations'
import { noteRowFactory } from '#tests/factories/notes'
import { termRowFactory } from '#tests/factories/terms'
import { createTestDb, type TestDb } from '#tests/setup/db'

import { digestActions } from '#/server/db/schema/digests'
import type { explanations } from '#/server/db/schema/explanations'
import type { notes } from '#/server/db/schema/notes'

import { selectDigest, type SelectDigestInput } from './select'

const day = '2026-11-21'

const scheduledAt = new Date(`${day}T08:30:00Z`)

const shownYesterday = new Date('2026-11-20T08:30:00Z')

interface RepeatCaseSetup {
	readonly hasCard: boolean
	readonly deletedAt?: Date
	readonly understood?: boolean
	readonly researched?: boolean
	readonly tied?: boolean
	readonly isPrivate?: boolean
}

describe('selectDigest', () => {
	let sqlite: Database
	let db: TestDb

	beforeEach(async () => {
		;({ sqlite, db } = await createTestDb())
		jest.useFakeTimers({ now: scheduledAt })
	})

	afterEach(() => {
		jest.useRealTimers()
		sqlite.close()
	})

	async function noteWithCard(
		noteValues: Partial<typeof notes.$inferInsert> = {},
		cardValues: Partial<typeof explanations.$inferInsert> = {},
	) {
		const note = await noteRowFactory.transient({ db }).create({ status: 'ready', ...noteValues })
		await explanationRowFactory.transient({ db }).create({ noteId: note.id, ...cardValues })

		return note
	}

	function select(overrides: Partial<SelectDigestInput> = {}) {
		return selectDigest(db, {
			day,
			timeZone: 'UTC',
			now: new Date(),
			limit: 5,
			researchedNow: new Set(),
			...overrides,
		})
	}

	it.each([
		['a ready note with a finished first card', [{}, { isDraft: false }], true],
		['a note with only a draft first card', [{}, { isDraft: true }], true],
		['a note with only a depth-2 card', [{}, { depth: 2 }], false],
		['a deleted note', [{ deletedAt: scheduledAt }, {}], false],
		['an archived note', [{ status: 'archived' }, {}], false],
		['a read note', [{ status: 'read' }, {}], false],
		['a kept note', [{ keptAt: scheduledAt }, {}], false],
	] as const)('checks eligibility for %s', async (_label, [noteValues, cardValues], eligible) => {
		const note = await noteWithCard(noteValues, cardValues)

		expect(select()).toMatchObject({ noteIds: eligible ? [note.id] : [], carriedOver: [] })
	})

	it.each(['new', 'queued', 'failed'] as const)(
		'skips a %s note without a card',
		async (status) => {
			await noteRowFactory.transient({ db }).create({ status })

			expect(select()).toMatchObject({ noteIds: [], carriedOver: [] })
		},
	)

	it.each([...digestActions, null])(
		'checks eligibility after an earlier digest item with action %o',
		async (action) => {
			const note = await noteWithCard({ firstShownAt: shownYesterday })
			const digest = await digestRowFactory.transient({ db }).create()
			await digestItemRowFactory
				.transient({ db })
				.create({ digestId: digest.id, noteId: note.id, position: 0, action })

			expect(select()).toMatchObject({ noteIds: action === null ? [note.id] : [], carriedOver: [] })
		},
	)

	it.each([
		['researched now and first shown outside a digest', [true, shownYesterday, false], false],
		['researched now and never shown', [true, null, false], true],
		['researched now and shown in an earlier digest', [true, shownYesterday, true], true],
		['shown outside a digest without research now', [false, shownYesterday, false], true],
	] as const)(
		'checks eligibility for a note %s',
		async (_label, [researched, firstShownAt, inDigest], eligible) => {
			const note = await noteWithCard({ firstShownAt })

			if (inDigest) {
				const digest = await digestRowFactory.transient({ db }).create()
				await digestItemRowFactory
					.transient({ db })
					.create({ digestId: digest.id, noteId: note.id, position: 0 })
			}

			const researchedNow = new Set(researched ? [note.id] : [])

			expect(select({ researchedNow })).toMatchObject({
				noteIds: eligible ? [note.id] : [],
				carriedOver: [],
			})
		},
	)

	it.each([
		['shown before the new note was saved', [{ firstShownAt: shownYesterday }, 'same'], true],
		['shown at the instant the new note was saved', [{ firstShownAt: scheduledAt }, 'same'], true],
		['read without a showing time', [{ status: 'read' }, 'same'], true],
		[
			'read without a showing time and saved at the same instant',
			[{ status: 'read', createdAt: scheduledAt }, 'same'],
			false,
		],
		['never shown', [{}, 'same'], false],
		[
			'shown and since deleted',
			[{ firstShownAt: shownYesterday, deletedAt: scheduledAt }, 'same'],
			false,
		],
		[
			'shown after the new note was saved',
			[{ firstShownAt: new Date(scheduledAt.getTime() + 1) }, 'same'],
			false,
		],
		['shown with a different term', [{ firstShownAt: shownYesterday }, 'different'], false],
		['shown when the new note has no term', [{ firstShownAt: shownYesterday }, 'none'], false],
	] as const)(
		'checks repeat priority when the older note was %s',
		async (_label, [olderValues, relation], isRepeat) => {
			const terms = termRowFactory.transient({ db })
			const sharedTerm = await terms.create({ term: 'pitch' })
			const otherTerm = await terms.create({ term: 'timbre' })
			await noteRowFactory
				.transient({ db })
				.create({ termId: sharedTerm.id, createdAt: shownYesterday, ...olderValues })
			const plain = await noteWithCard({ createdAt: shownYesterday })
			const termIds = { same: sharedTerm.id, different: otherTerm.id, none: null }
			const latest = await noteWithCard({ termId: termIds[relation] })

			expect(select().noteIds).toEqual(isRepeat ? [latest.id, plain.id] : [plain.id, latest.id])
		},
	)

	it('selects the earlier shown note in place of its repeat', async () => {
		const term = await termRowFactory.transient({ db }).create()

		const earlier = await noteWithCard({
			termId: term.id,
			firstShownAt: shownYesterday,
			createdAt: shownYesterday,
		})

		await noteWithCard({ termId: term.id })

		expect(select().noteIds).toEqual([earlier.id])
	})

	it.each([
		['the repeat has no card', { hasCard: false }, ['earlier', 'plain']],
		['both have cards', { hasCard: true }, ['earlier', 'plain']],
		['the repeat was deleted', { hasCard: true, deletedAt: scheduledAt }, ['plain', 'earlier']],
		['the earlier note was understood', { hasCard: true, understood: true }, ['repeat', 'plain']],
		[
			'research now excludes the earlier note',
			{ hasCard: true, researched: true },
			['repeat', 'plain'],
		],
		[
			'both were saved and shown at the same instant',
			{ hasCard: true, tied: true },
			['earlier', 'plain'],
		],
		['the earlier note is private', { hasCard: true, isPrivate: true }, ['earlier', 'plain']],
	] satisfies [string, RepeatCaseSetup, ('earlier' | 'plain' | 'repeat')[]][])(
		'orders and deduplicates a repeat pair when %s',
		async (_label, setup: RepeatCaseSetup, expected) => {
			const term = await termRowFactory.transient({ db }).create()
			const earlierTime = setup.tied === true ? scheduledAt : shownYesterday

			const earlier = await noteWithCard({
				termId: term.id,
				firstShownAt: earlierTime,
				createdAt: earlierTime,
				isPrivate: setup.isPrivate,
			})

			const repeat = await noteRowFactory.transient({ db }).create({
				termId: term.id,
				status: setup.hasCard ? 'ready' : 'new',
				firstShownAt: setup.tied === true ? scheduledAt : null,
				deletedAt: setup.deletedAt,
			})

			const plain = await noteWithCard({
				createdAt: new Date('2026-11-19T08:30:00Z'),
				isPrivate: setup.isPrivate,
			})

			if (setup.hasCard) {
				await explanationRowFactory.transient({ db }).create({ noteId: repeat.id })
			}

			if (setup.understood === true) {
				const digest = await digestRowFactory.transient({ db }).create()
				await digestItemRowFactory.transient({ db }).create({
					digestId: digest.id,
					noteId: earlier.id,
					position: 0,
					action: 'understood',
				})
			}

			const researchedNow = new Set(setup.researched === true ? [earlier.id] : [])
			const ids = { earlier: earlier.id, repeat: repeat.id, plain: plain.id }
			expect(select({ researchedNow })).toMatchObject({
				noteIds: expected.map((note) => ids[note]),
				carriedOver: [],
			})
		},
	)
})
