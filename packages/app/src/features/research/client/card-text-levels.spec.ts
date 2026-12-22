// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { describe, expect, it } from 'bun:test'
import { cardView, levelCard, levels, type LevelParts } from '#tests/factories/card-views'
import * as v from 'valibot'

import { cardEn } from '#/lib/i18n/card-en'
import { cardRu } from '#/lib/i18n/card-ru'

import { cardViewSchema, type CardView } from '../shared/card-view'
import { cardLayout, type Depth } from './card-panel'
import { waitTexts, type TextContext } from './card-text'

const error = { kind: 'error', cause: null, attempts: 1, at: '2026-11-19T06:41:00.000Z' } as const

const english = { strings: cardEn, locale: 'en' }

function withLevel(second: LevelParts = {}) {
	return cardView('technology', {
		note: { status: 'read' },
		levels: levels({ card: levelCard('technology', 1) }, second),
	})
}

function texts(
	view: CardView,
	depth: Depth,
	{ strings, locale }: Pick<TextContext, 'strings' | 'locale'> = english,
) {
	const { panel } = cardLayout(view, depth)

	return panel.kind === 'wait'
		? waitTexts(view, panel, { strings, locale, timeZone: 'UTC', batchTime: '06:30' })
		: null
}

describe('waitTexts', () => {
	it.each([
		{
			locale: 'en',
			strings: cardEn,
			expected: {
				title: 'Couldn’t write this level',
				text: 'No engine is set up to write it. Add one in Engine settings, then try again.',
				meta: 'No engine · 06:41',
			},
		},
		{
			locale: 'ru',
			strings: cardRu,
			expected: {
				title: 'Не удалось написать этот уровень',
				text: 'Для этого уровня не настроен ни один движок. Добавьте его в настройках движков и попробуйте снова.',
				meta: 'Нет движка · 06:41',
			},
		},
	])('explains the missing engine for a level in $locale', ({ strings, locale, expected }) => {
		const view = withLevel({ failure: { ...error, cause: 'no_engine' } })

		expect(texts(view, 2, { strings, locale })).toEqual(expected)
	})

	it.each([
		{
			locale: 'en',
			strings: cardEn,
			expected: {
				title: 'Couldn’t write this level',
				text: 'There is no category to write it in. Add one under Categories in Settings, then try again.',
				meta: 'No category · 06:41',
			},
		},
		{
			locale: 'ru',
			strings: cardRu,
			expected: {
				title: 'Не удалось написать этот уровень',
				text: 'Не осталось ни одной категории. Добавьте её в настройках, в разделе «Категории», и попробуйте снова.',
				meta: 'Нет категории · 06:41',
			},
		},
	])('explains the missing category for a level in $locale', ({ strings, locale, expected }) => {
		const view = withLevel({ failure: { ...error, cause: 'no_category' } })

		expect(texts(view, 2, { strings, locale })).toEqual(expected)
	})

	it('describes a timeout with the retries and time', () => {
		const view = withLevel({ failure: { ...error, kind: 'timeout', attempts: 3 } })

		expect(texts(view, 2)).toEqual({
			title: 'Couldn’t write this level',
			text: 'The engine timed out.',
			meta: 'Timeout · 2 retries · 06:41',
		})
	})

	it.each([
		{
			locale: 'en',
			strings: cardEn,
			expected: {
				title: 'Couldn’t write this level',
				text: 'The engine rejected its key. Check it in Engine settings, then try again.',
				meta: 'Key rejected · 06:41',
			},
		},
		{
			locale: 'ru',
			strings: cardRu,
			expected: {
				title: 'Не удалось написать этот уровень',
				text: 'Движок отклонил ключ. Проверьте его в настройках движков и попробуйте снова.',
				meta: 'Ключ отклонён · 06:41',
			},
		},
	])('explains a rejected key for a level in $locale', ({ strings, locale, expected }) => {
		const view = withLevel({ failure: { ...error, kind: 'auth' } })

		expect(texts(view, 2, { strings, locale })).toEqual(expected)
	})

	it('keeps the generic reason and retries for a first card with a rejected key', () => {
		const view = cardView('concept', {
			note: { status: 'failed' },
			research: { failure: { ...error, kind: 'auth' } },
		})

		expect(texts(view, 1)).toEqual({
			title: 'Couldn’t write this card',
			text: 'The engine couldn’t write it. Check the engine in Settings if this repeats. Try again, or change the category first.',
			meta: 'Key rejected · 0 retries · 06:41',
		})
	})

	it('gives a generic reason for a level and keeps the advice for a failed first card', () => {
		const level = withLevel({ failure: error })
		const first = cardView('concept', { note: { status: 'failed' }, research: { failure: error } })

		expect(texts(level, 2)).toMatchObject({
			title: 'Couldn’t write this level',
			text: 'The engine couldn’t write it. Check the engine in Settings if this repeats.',
		})
		expect(texts(first, 1)).toEqual({
			title: 'Couldn’t write this card',
			text: 'The engine couldn’t write it. Check the engine in Settings if this repeats. Try again, or change the category first.',
			meta: 'Error · 0 retries · 06:41',
		})
	})

	it('shows the unwritten text for a stored view whose levels have no failure field', () => {
		const stored = withLevel()
		const decoded = v.parse(cardViewSchema, stored)

		expect(decoded.levels[1]).not.toHaveProperty('failure')
		expect(texts(decoded, 2)).toEqual({
			title: 'How it works isn’t written yet',
			text: 'Deeper asks for it in tonight’s run.',
			meta: null,
		})
	})
})
