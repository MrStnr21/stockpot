// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { describe, expect, it, mock } from 'bun:test'
import { categoryRowFactory } from '#tests/factories/categories'
import { configuredSettingsFactory } from '#tests/factories/settings'
import { createTestDb } from '#tests/setup/db'
import { fakeEngine } from '#tests/setup/fake-engine'

import { EngineError, type EngineNote } from '#/server/engines/contract'
import { createRouter } from '#/server/engines/router'

import { suggestShortcut } from './shortcut'
import { shortcutCapture } from './shortcut-protocol'
import { createSuggester } from './suggest'

function captured(input = 'Kafka', url: string | null = null) {
	const capture = shortcutCapture(input, url)

	if (capture === null) {
		throw new Error('Expected a usable capture')
	}

	return capture
}

describe('Shortcut private suggestions', () => {
	it.each([false, true])(
		'sends only the normalized term to the engine (fails: %s)',
		async (fails) => {
			const { db, sqlite } = await createTestDb()

			try {
				const category = await categoryRowFactory.transient({ db }).create()
				const settings = configuredSettingsFactory.build()
				const received: EngineNote[] = []

				const engine = fakeEngine({
					clock: { ms: 0 },
					received,
					reply: () => ({
						delayMs: 0,
						answer: fails
							? new EngineError({ kind: 'auth' }, 'Suggestion unavailable')
							: { categories: [String(category.id)], senses: [], language: 'en' },
					}),
				})

				const router = createRouter({
					db,
					settings: () => settings,
					agentCommand: null,
					build: () => ({ gemini: engine, 'agent-command': null, 'openai-compatible': null }),
				})

				const url = 'https://example.test/article'
				const capture = { ...captured('KAFKA!', url), context: 'A private selection' }

				const answer = await suggestShortcut(db, createSuggester({ router }), {
					capture,
					history: [],
					language: 'en',
				})

				expect(answer?.source).toBe(fails ? 'none' : 'engine')
				expect(received).toEqual([
					{ term: 'kafka', text: null, context: null, url: null, isPrivate: true },
				])
			} finally {
				sqlite.close()
			}
		},
	)

	it('keeps the URL out of the engine even when it is the note’s text', async () => {
		const { db, sqlite } = await createTestDb()

		try {
			const suggest = mock(async () => {
				throw new Error('Unexpected suggestion')
			})

			const capture = captured('', 'https://example.test/article')

			expect(
				await suggestShortcut(db, { suggest }, { capture, history: [], language: 'en' }),
			).toBeNull()
			expect(suggest).not.toHaveBeenCalled()
		} finally {
			sqlite.close()
		}
	})
})
