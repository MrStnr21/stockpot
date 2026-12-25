// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { describe, expect, it } from 'bun:test'
import { todayItemFactory, todayView } from '#tests/setup/today-controller'

import {
	allReadSummary,
	applyOptimistic,
	cardActions,
	doneLabel,
	doneRows,
	labels,
	progressOf,
	reasonLabel,
	replaceItem,
} from './today-model'

describe('Today model', () => {
	it('offers Deeper for a word alone', () => {
		expect(cardActions({ canGoDeeper: true })).toEqual([
			'understood',
			'deeper',
			'kept',
			'dismissed',
		])
		expect(cardActions({ canGoDeeper: false })).toEqual(['understood', 'kept', 'dismissed'])
	})

	it('names the level of a repeat only for a card that has levels', () => {
		expect([
			reasonLabel({ reason: { kind: 'repeat', level: 2 }, canGoDeeper: true }, 'en', 'UTC'),
			reasonLabel({ reason: { kind: 'repeat', level: 2 }, canGoDeeper: false }, 'en', 'UTC'),
		]).toEqual(['Repeat · level 2', 'Repeat'])
	})

	it('gives empty progress without an all-read state', () => {
		expect(progressOf([])).toEqual({
			total: 0,
			read: 0,
			open: 0,
			openMinutes: 0,
			totalMinutes: 0,
			fraction: 0,
			allRead: false,
		})
		expect(allReadSummary(todayView([]), 'en')).toBeNull()
	})

	it('counts all visible items and uses only open minutes until all are done', () => {
		const first = todayItemFactory.build({ card: { minutes: 3 } })
		const second = todayItemFactory.build({ card: { minutes: 5 } })
		const initial = todayView([first, second])
		const partial = applyOptimistic(initial, first.card.noteId, 'dismissed')
		const allRead = applyOptimistic(partial, second.card.noteId, 'kept')

		expect(labels(progressOf(initial.items), 'en')).toEqual({
			read: '0 of 2 read',
			count: '0 of 2',
			time: 'About 8 min',
		})
		expect(labels(progressOf(partial.items), 'en')).toEqual({
			read: '1 of 2 read',
			count: '1 of 2',
			time: 'About 5 min left',
		})
		expect(labels(progressOf(allRead.items), 'en')).toEqual({
			read: '2 of 2 read',
			count: '2 of 2',
			time: 'Done in 8 min',
		})
	})

	it('moves an optimistically handled item to done and restores its position on undo or rollback', () => {
		const first = todayItemFactory.build()
		const second = todayItemFactory.build()
		const initial = todayView([first, second])
		const pending = applyOptimistic(initial, first.card.noteId, 'dismissed')

		expect(doneRows(pending.items)).toEqual([{ ...first, action: 'dismissed', actedBy: 'today' }])
		expect(applyOptimistic(pending, first.card.noteId, 'undo')).toEqual(initial)
		expect(replaceItem({ ...pending, items: [second] }, first.card.noteId, first)).toEqual(initial)
	})

	it('uses the known action order and position for rows without a local order', () => {
		const earlier = todayItemFactory.build({ action: 'deeper', actedBy: 'today', deeperLevel: 3 })
		const later = todayItemFactory.build({ action: 'dismissed', actedBy: 'today' })
		const items = [later, earlier]

		expect(doneRows(items).map((item) => doneLabel(item, 'en'))).toEqual([
			'Level 3 tonight',
			'Deleted',
		])
		expect(
			doneRows(items, [later.card.noteId, earlier.card.noteId]).map((item) =>
				doneLabel(item, 'en'),
			),
		).toEqual(['Deleted', 'Level 3 tonight'])
	})

	it('summarizes completed cards, tonight’s work and the remaining terms', () => {
		const queued = todayItemFactory.build({
			action: 'deeper',
			actedBy: 'today',
			deeperLevel: 2,
			card: { title: 'Idempotency' },
		})

		const deepest = todayItemFactory.build({ action: 'deeper', actedBy: 'today' })

		const view = {
			...todayView([queued, deepest]),
			tomorrow: { count: 4, terms: ['Bauhaus', 'CRDT'] },
		}

		expect(allReadSummary(view, 'en')).toEqual({
			cards: '2 cards this morning.',
			deeper: 'Idempotency goes deeper tonight.',
			tomorrow: '4 more wait for tomorrow: Bauhaus and CRDT.',
		})
		expect(allReadSummary(view, 'ru')?.cards).toBe('Сегодня утром было 2 карточки.')
	})

	it('uses the digest time zone when naming the weekday a card leaves', () => {
		expect(
			reasonLabel(
				{ reason: { kind: 'leaves', at: '2026-11-20T01:00:00.000Z' }, canGoDeeper: false },
				'en',
				'America/New_York',
			),
		).toBe('Leaves Thursday')
	})
})
