// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { afterEach, beforeEach, describe, expect, it, spyOn, type Mock } from 'bun:test'
import { suggestInputFactory } from '#tests/factories/engine-input'
import { createTestDb } from '#tests/setup/db'
import { errorOf } from '#tests/setup/engines'

import { EngineError, redactPrivate } from './contract'
import { createOpenAiCompatibleEngine } from './openai-compatible'

describe('OpenAI-compatible redirects', () => {
	let request: Mock<typeof fetch>

	beforeEach(() => {
		request = spyOn(globalThis, 'fetch')
	})

	afterEach(() => {
		request.mockRestore()
	})

	it.each([301, 302, 307])('refuses status %d without forwarding the request', async (status) => {
		const { db } = await createTestDb()
		const input = redactPrivate(suggestInputFactory.build())

		const engine = createOpenAiCompatibleEngine({
			db,
			settings: () => ({
				baseUrl: 'https://model.example/v1',
				apiKey: 'test-key-a',
				models: { fast: null, standard: 'model-a', deep: null },
			}),
		})

		request.mockResolvedValue(
			new Response(null, { status, headers: { Location: 'https://other.example/v1' } }),
		)

		const error = await errorOf(engine.suggest(input, { tier: 'standard', timeoutMs: 10_000 }))

		expect(error).not.toBeInstanceOf(EngineError)
		expect(error.message).toBe(
			`The OpenAI-compatible endpoint redirected with status ${status}. Set its base URL to the final address.`,
		)
		expect(request).toHaveBeenCalledTimes(1)
		expect(request).toHaveBeenCalledWith(
			new URL('https://model.example/v1/chat/completions'),
			expect.objectContaining({ method: 'POST', redirect: 'manual' }),
		)
	})
})
