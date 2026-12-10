// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { describe, expect, it } from 'bun:test'
import { cardView } from '#tests/factories/card-views'
import * as v from 'valibot'

import { cardEn } from '#/lib/i18n/card-en'
import { cardRu } from '#/lib/i18n/card-ru'

import { cardViewSchema, type CardView } from '../shared/card-view'
import { cardLayout } from './card-panel'
import { waitTexts, type TextContext } from './card-text'

const failure = { kind: 'error', attempts: 1, at: '2026-11-19T06:41:00.000Z' } as const

function texts(view: CardView, strings: TextContext['strings'], locale: string) {
	const { panel } = cardLayout(view, 1)

	return panel.kind === 'wait'
		? waitTexts(view, panel, { strings, locale, timeZone: 'UTC', batchTime: '06:30' })
		: null
}

describe('waitTexts', () => {
	it.each([
		[
			'en',
			{
				strings: cardEn,
				text: 'No engine is set up to write it. Add one in Engine settings, then try again.',
				kind: 'No engine',
			},
		],
		[
			'ru',
			{
				strings: cardRu,
				text: 'Для неё не настроен ни один движок. Добавьте его в настройках движков и попробуйте снова.',
				kind: 'Нет движка',
			},
		],
	] as const)('explains the missing engine in %s', (locale, { strings, text, kind }) => {
		const noEngine = { ...failure, cause: 'no_engine' } as const

		const view = cardView('concept', {
			note: { status: 'failed' },
			research: { failure: noEngine },
		})

		expect(texts(view, strings, locale)).toEqual({
			title: strings.failedTitle,
			text,
			meta: `${kind} · 06:41`,
		})
	})

	it('keeps the generic text for a view stored before cause was added', () => {
		const view = cardView('concept', { note: { status: 'failed' } })
		const stored = { ...view, research: { ...view.research, failure } }
		const decoded = v.parse(cardViewSchema, stored)

		expect(decoded.research.failure).toEqual({ ...failure, cause: null })
		expect(texts(decoded, cardEn, 'en')).toMatchObject({
			text: 'The engine couldn’t write it. Check the engine in Settings if this repeats. Try again, or change the category first.',
		})
	})
})
