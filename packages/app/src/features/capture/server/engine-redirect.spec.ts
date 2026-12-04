// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { afterEach, beforeEach, describe, expect, it, mock, spyOn } from 'bun:test'
import { faker } from '@faker-js/faker'
import { categoryRowFactory } from '#tests/factories/categories'
import { configuredSettingsFactory } from '#tests/factories/settings'
import { createTestDb, type TestDb } from '#tests/setup/db'

import { redactPrivate } from '#/server/engines/contract'
import { createOpenAiCompatibleEngine } from '#/server/engines/openai-compatible'
import { createEngineTester } from '#/server/engines/probe'
import { log } from '#/server/log'

import { createSuggester } from './suggest'

const reason =
	'The OpenAI-compatible endpoint redirected with status 308. Set its base URL to the final address.'

describe('OpenAI-compatible redirect warnings', () => {
	let db: TestDb
	let settings: ReturnType<typeof configuredSettingsFactory.build>
	let engine: ReturnType<typeof createOpenAiCompatibleEngine>
	let warn: ReturnType<typeof spyOn<typeof log, 'warn'>>

	beforeEach(async () => {
		;({ db } = await createTestDb())
		settings = configuredSettingsFactory.build()
		engine = createOpenAiCompatibleEngine({
			db,
			settings: () => settings.engines['openai-compatible'],
		})
		spyOn(globalThis, 'fetch').mockResolvedValue(
			new Response(faker.lorem.sentence(), {
				status: 308,
				headers: { Location: faker.internet.url() },
			}),
		)
		warn = spyOn(log, 'warn').mockImplementation(() => {
			// Keep the expected failure out of the test output.
		})
	})

	afterEach(() => {
		mock.restore()
	})

	it('logs only the status and remedy for a refused engine redirect', async () => {
		const startedAt = new Date()

		const probe = createEngineTester({
			engines: () => ({ 'openai-compatible': engine, gemini: null, 'agent-command': null }),
			settings: () => settings,
			agentCommand: null,
			now: () => startedAt,
		})

		expect(await probe.test('openai-compatible')).toEqual({
			status: 'done',
			result: { engine: 'openai-compatible', outcome: 'error', testedAt: startedAt.toISOString() },
		})
		expect(warn.mock.calls).toEqual([
			[
				'Engine test failed',
				{
					engine: 'openai-compatible',
					outcome: 'error',
					error: 'EngineRedirectError',
					reason,
				},
			],
		])
	})

	it('logs only the status and remedy for a refused suggestion redirect', async () => {
		await categoryRowFactory.transient({ db }).create()
		const note = { text: faker.lorem.word(), url: null, context: null, isPrivate: false }

		const service = createSuggester({
			router: {
				suggest: async (input) =>
					engine.suggest(redactPrivate(input), { tier: 'fast', timeoutMs: 3000 }),
			},
		})

		expect(
			await service.suggest(db, { note, history: [], language: settings.cardLanguage }),
		).toMatchObject({ source: 'none', pending: false })
		expect(warn.mock.calls).toEqual([
			['Category suggestion failed', { name: 'EngineRedirectError', reason }],
		])
	})
})
