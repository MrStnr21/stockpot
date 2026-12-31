// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { beforeEach, describe, expect, it } from 'bun:test'
import { reportCardFactory } from '#tests/factories/cards'
import { firstCardInput } from '#tests/factories/engine-input'
import explainCard from '#tests/recordings/gemini/explain-card.json'
import explainFacts from '#tests/recordings/gemini/explain-facts.json'
import { createTestDb, type TestDb } from '#tests/setup/db'
import { errorOf } from '#tests/setup/engines'
import {
	fakeGeminiFetch,
	recorded,
	suggestionSaying,
	type Answer,
	type SentRequest,
} from '#tests/setup/gemini'
import { groundedSaying, ideaInput, modelOf, planSaying } from '#tests/setup/gemini-research'

import { redactPrivate, type Engine } from './contract'
import { createGeminiEngine } from './gemini'
import { defaultEngines, type EngineSettings } from './settings'

const cardInput = redactPrivate(firstCardInput())

const standard = { tier: 'standard', timeoutMs: 10_000 } as const

/** The recorded card's two answers, reported as from the default `standard` model. */
function cardAnswers(): Answer[] {
	return [explainFacts, explainCard].map(({ status, body }) =>
		recorded({ status, body: { ...body, modelVersion: 'gemini-3.5-flash-lite' } }),
	)
}

describe("Gemini's default models", () => {
	let db: TestDb
	let sent: SentRequest[]
	let answers: Answer[]
	let current: EngineSettings['gemini']
	let start: () => Engine

	beforeEach(async () => {
		;({ db } = await createTestDb())
		sent = []
		answers = []
		current = { ...defaultEngines().gemini, apiKey: 'test-key-a' }
		start = () =>
			createGeminiEngine({
				db,
				settings: () => current,
				fetch: fakeGeminiFetch(() => answers.shift(), sent),
			})
	})

	it('write a card with the same requests as the retired name they replace', async () => {
		const engine = start()

		answers = [...cardAnswers(), ...cardAnswers()]
		await engine.explain(cardInput, standard)
		current = { ...current, models: { ...current.models, standard: 'gemini-2.5-flash' } }
		await engine.explain(cardInput, standard)

		const [facts, card, retiredFacts, retiredCard] = sent

		expect(sent.map((request) => modelOf(request))).toEqual([
			'gemini-3.5-flash-lite',
			'gemini-3.5-flash-lite',
			'gemini-2.5-flash',
			'gemini-2.5-flash',
		])
		expect([facts.body, card.body]).toEqual([retiredFacts.body, retiredCard.body])
	})

	it("keep the standard tier's daily count after a restart", async () => {
		const limit = { perMinute: null, perDay: 2 }

		current = { ...current, limits: { ...current.limits, standard: limit } }
		answers = cardAnswers()
		await start().explain(cardInput, standard)

		expect(await errorOf(start().explain(cardInput, standard))).toMatchObject({
			kind: 'rate_limited',
		})
		expect(sent).toHaveLength(2)
	})

	it('write a report without asking for more thinking than the model does itself', async () => {
		answers = [
			planSaying(['What exists?', 'What are the risks?']),
			groundedSaying('Notes'),
			groundedSaying('Notes'),
			suggestionSaying(JSON.stringify(reportCardFactory.build())),
		]
		await start().research(redactPrivate(ideaInput()), { tier: 'deep', timeoutMs: 10_000 })

		expect(sent).toHaveLength(4)
		expect(sent.some(({ text }) => text.includes('thinkingConfig'))).toBe(false)
	})
})
