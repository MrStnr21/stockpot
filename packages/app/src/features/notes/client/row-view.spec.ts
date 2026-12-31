// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { describe, expect, it } from 'bun:test'
import { faker } from '@faker-js/faker'
import { listedNoteFactory } from '#tests/factories/listed-notes'

import { en } from '#/lib/i18n/en'
import { ru } from '#/lib/i18n/ru'

import { listStatuses, type NoteArchive, type NotesCategory } from '../shared/types'
import type { NotesStrings } from './notes-controller.svelte'
import { otherLook, rowState, rowView, statusLabels, type NotesListStrings } from './row-view'

const technology: NotesCategory = { id: 1, name: 'Technology', color: 'tech', icon: 'tech' }

const categories = new Map([[technology.id, technology]])

describe('a row of the notes list', () => {
	it('wears its category’s look, and the Other look without a known category', () => {
		const looks = [1, 7, null].map(
			(categoryId) => rowView(listedNoteFactory.build({ categoryId }), categories, en.notes).look,
		)

		expect(looks).toEqual([{ color: 'tech', icon: 'tech' }, otherLook, otherLook])
	})

	it('says the status, the flag and the lock in words', () => {
		const labels = statusLabels(en.notes)

		const states = [
			{ status: 'read', flag: null, private: false } as const,
			{ status: 'ready', flag: 'draft', private: true } as const,
		].map((row) => rowState(row, labels, en.notes))

		expect(states).toEqual(['Read', 'Ready, Draft, Private'])
	})

	it('shows the card’s sense, else where the note was seen, else nothing', () => {
		const sense = faker.lorem.words(3)
		const context = faker.lorem.sentence()

		const subtitles = [
			{ sense, context },
			{ sense: null, context },
			{ sense: ' ', context: null },
		].map((fields) => rowView(listedNoteFactory.build(fields), categories, en.notes).subtitle)

		expect(subtitles).toEqual([sense, context, null])
	})

	it.each<[NoteArchive, NotesListStrings, string]>([
		['unread', en.notes, 'Unread for 7 days'],
		['unseen', en.notes, 'Never shown in 14 days'],
		['unread', ru.notes, 'Не прочитана 7 дней'],
		['unseen', ru.notes, 'Не показана за 14 дней'],
	])('shows the %s archive reason in place of the sense', (archive, strings, subtitle) => {
		const row = listedNoteFactory.build({ status: 'archived', archive, sense: 'a runner' })

		expect(rowView(row, categories, strings).subtitle).toBe(subtitle)
	})

	it('shows the sense for a manual archive and a row restored in place', () => {
		const sense = 'a runner'
		const manual = listedNoteFactory.build({ status: 'archived', archive: null, sense })
		const restored = listedNoteFactory.build({ status: 'ready', archive: 'unread', sense })

		expect([manual, restored].map((row) => rowView(row, categories, en.notes).subtitle)).toEqual([
			sense,
			sense,
		])
	})

	it('shows the snippet in search results instead of the archive reason', () => {
		const snippet = [
			{ text: '…serves them and ', match: false },
			{ text: 'stream', match: true },
		]

		const row = listedNoteFactory.build({ status: 'archived', archive: 'unread', snippet })
		const view = rowView(row, categories, en.notes)

		expect(view).toMatchObject({ segments: snippet, subtitle: null })
	})

	it('labels every status in both languages', () => {
		for (const strings of [en.notes, ru.notes]) {
			const labels = statusLabels(strings)

			expect(listStatuses.every((status) => labels[status].length > 0)).toBe(true)
		}
	})

	it('carries every text the list’s logic writes in both languages', () => {
		const catalogs: NotesStrings[] = [en.notes, ru.notes]

		expect(catalogs.every((strings) => strings.selectLimitToast.length > 0)).toBe(true)
	})
})
