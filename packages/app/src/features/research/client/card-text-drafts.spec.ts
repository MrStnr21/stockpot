// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { afterEach, beforeEach, describe, expect, it, jest } from 'bun:test'
import { cardView, jobView, levelCard, levels } from '#tests/factories/card-views'
import { partAt } from '#tests/setup/card-parts'

import { cardEn } from '#/lib/i18n/card-en'
import { cardRu } from '#/lib/i18n/card-ru'

import type { FailureView, JobView } from '../shared/card-view'
import { bannerTexts } from './card-banner'
import { cardLayout } from './card-panel'
import { waitTexts, type TextContext } from './card-text'

const english = { strings: cardEn, locale: 'en', timeZone: 'UTC', batchTime: '06:30' }

const russian = { ...english, strings: cardRu, locale: 'ru' }

const failure = { kind: 'auth', cause: null, attempts: 1, at: '2026-11-19T06:41:00Z' } as const

const key = { ...failure, engine: 'gemini' }

const signedOut = { ...failure, engine: 'agent-command' }

function draftBanner(
	redoFailure: FailureView | null,
	context: TextContext,
	job: JobView | null = null,
) {
	const view = cardView('technology', {
		note: { status: 'ready' },
		levels: levels({
			card: levelCard('technology', 1, { isDraft: true, redoAt: job?.runAt ?? null }),
			failure: redoFailure,
			job,
		}),
	})

	const { panel } = cardLayout(view)

	return panel.kind === 'blocks' ? bannerTexts(panel, context) : null
}

function levelTexts(levelFailure: FailureView, context: TextContext) {
	const view = cardView('vocabulary', {
		note: { status: 'ready' },
		levels: levels({ card: levelCard('vocabulary', 1) }, { failure: levelFailure }),
	})

	const panel = partAt(view, 2)

	return panel?.kind === 'wait' ? waitTexts(view, panel, context) : null
}

describe('card failure texts', () => {
	describe('a draft with a rewrite job', () => {
		const now = '2026-11-19T06:40:00Z'
		const later = '2026-11-19T07:40:00Z'

		beforeEach(() => {
			jest.useFakeTimers({ now: new Date(now) })
		})

		afterEach(() => {
			jest.useRealTimers()
		})

		it.each([
			[
				english,
				'Written by the backup engine while the main one was at its limit. It is being rewritten now.',
			],
			[russian, 'Написан запасным движком, пока основной упёрся в лимит. Сейчас его переписывают.'],
		] as const)('says a due or running rewrite is happening now (%#)', (context, text) => {
			expect(draftBanner(null, context, jobView({ runAt: now }))?.text).toBe(text)
			const running = jobView({ runAt: '2026-11-19T06:39:00Z', state: 'researching' })

			expect(draftBanner(null, context, running)?.text).toBe(text)
		})

		it('shows the reset time for a future rewrite', () => {
			expect(draftBanner(null, english, jobView({ runAt: later }))?.text).toBe(
				'Written by the backup engine while the main one was at its limit. It is rewritten after the limit resets, around 07:40.',
			)
		})
	})

	it.each([
		[
			english,
			key,
			{
				title: 'Draft.',
				text: 'Written by the backup engine while the main one was at its limit. It wasn’t rewritten: the main engine rejected its key. Check it in Engine settings.',
			},
		],
		[
			russian,
			key,
			{
				title: 'Черновик.',
				text: 'Написан запасным движком, пока основной упёрся в лимит. Не переписан: основной движок отклонил ключ. Проверьте его в настройках движков.',
			},
		],
		[
			english,
			signedOut,
			{
				title: 'Draft.',
				text: 'Written by the backup engine while the main one was at its limit. It wasn’t rewritten: the agent command isn’t signed in. Sign in to it on the server.',
			},
		],
		[
			russian,
			signedOut,
			{
				title: 'Черновик.',
				text: 'Написан запасным движком, пока основной упёрся в лимит. Не переписан: агент-команда не вошла в аккаунт. Войдите в неё на сервере.',
			},
		],
	] as const)('explains a failed draft rewrite (%#)', (context, redoFailure, expected) => {
		expect(draftBanner(redoFailure, context)).toEqual(expected)
	})

	it.each([
		[
			english,
			'Written by the backup engine while the main one was at its limit. It wasn’t rewritten: there is no category left. Add one under Categories in Settings.',
		],
		[
			russian,
			'Написан запасным движком, пока основной упёрся в лимит. Не переписан: не осталось ни одной категории. Добавьте её в настройках, в разделе «Категории».',
		],
	] as const)('says that a draft has no category to be rewritten in (%#)', (context, text) => {
		const noCategory = { ...failure, kind: 'error', cause: 'no_category' } as const

		expect(draftBanner(noCategory, context)?.text).toBe(text)
	})

	it.each([null, { ...failure, kind: 'timeout' }] as const)(
		'keeps the regular draft banner after %p',
		(redoFailure) => {
			expect(draftBanner(redoFailure, english)).toEqual({
				title: 'Draft.',
				text: 'Written by the backup engine while the main one was at its limit.',
			})
		},
	)

	it.each([
		[
			english,
			'The agent command isn’t signed in. Sign in to it on the server, then try again.',
			'Not signed in · 06:41',
		],
		[
			russian,
			'Агент-команда не вошла в аккаунт. Войдите в неё на сервере и попробуйте снова.',
			'Вход не выполнен · 06:41',
		],
	] as const)('explains the sign-in failure on a deeper level (%#)', (context, text, meta) => {
		expect(levelTexts(signedOut, context)).toMatchObject({ text, meta })
	})

	it.each([key, failure])(
		'keeps the rejected-key text when the engine is a key engine or unknown',
		(levelFailure) => {
			expect(levelTexts(levelFailure, english)).toMatchObject({
				text: 'The engine rejected its key. Check it in Engine settings, then try again.',
				meta: 'Key rejected · 06:41',
			})
		},
	)
})
