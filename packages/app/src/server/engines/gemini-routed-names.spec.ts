// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { afterEach, beforeEach, describe, expect, it, setSystemTime } from 'bun:test'
import { firstCardInput } from '#tests/factories/engine-input'
import { engineRunRowFactory } from '#tests/factories/jobs'
import explainCard from '#tests/recordings/gemini/explain-card.json'
import explainFacts from '#tests/recordings/gemini/explain-facts.json'
import quotaExceeded from '#tests/recordings/gemini/quota-exceeded.json'
import { createTestDb, type TestDb } from '#tests/setup/db'
import { errorOf } from '#tests/setup/engines'
import { fakeGeminiFetch, recorded, type Answer, type SentRequest } from '#tests/setup/gemini'
import { modelOf } from '#tests/setup/gemini-research'

import { engineRuns } from '#/server/db/schema/jobs'

import { redactPrivate, type Engine } from './contract'
import { createGeminiEngine } from './gemini'
import { defaultEngines, type EngineSettings } from './settings'

const cardInput = redactPrivate(firstCardInput())

const standard = { tier: 'standard', timeoutMs: 10_000 } as const

const deep = { tier: 'deep', timeoutMs: 10_000 } as const

const oneCardADay = { perMinute: null, perDay: 2 }

const oneCardAMinute = { perMinute: 2, perDay: null }

const now = new Date('2026-12-31T20:00:00Z')

const midnight = new Date('2027-01-01T08:00:00Z')

const nextMinute = new Date('2026-12-31T20:01:00Z')

/** The recorded card's two answers, reported as from `modelVersion`. */
function cardFrom(modelVersion: string): Answer[] {
	return [explainFacts, explainCard].map(({ status, body }) =>
		recorded({ status, body: { ...body, modelVersion } }),
	)
}

describe('Gemini limits for the names Google routes to another model', () => {
	let db: TestDb
	let sent: SentRequest[]
	let answers: Answer[]
	let current: EngineSettings['gemini']

	/** An engine as a new process starts it: its counters come only from `engine_runs`. */
	function start(): Engine {
		const fetch = fakeGeminiFetch(() => answers.shift(), sent)

		return createGeminiEngine({ db, settings: () => current, fetch })
	}

	beforeEach(async () => {
		setSystemTime(now)
		;({ db } = await createTestDb())
		sent = []
		answers = []
		current = { ...defaultEngines().gemini, apiKey: 'test-key-a' }
	})

	afterEach(() => {
		setSystemTime()
	})

	it.each([
		['gemini-2.5-flash', 'gemini-3.5-flash-lite', 'daily', oneCardADay, midnight],
		['gemini-2.5-flash', 'gemini-3.5-flash-lite', 'per-minute', oneCardAMinute, nextMinute],
		['gemini-2.5-pro', 'gemini-3.8-flash', 'daily', oneCardADay, midnight],
		['gemini-2.5-pro', 'gemini-3.8-flash', 'per-minute', oneCardAMinute, nextMinute],
		['models/gemini-2.5-flash', 'gemini-3.5-flash-lite', 'daily', oneCardADay, midnight],
	])('keep a card of %s, answered by %s, in the %s count after a restart', async (...example) => {
		const [saved, reported, window, limit, resetsAt] = example

		current = {
			...current,
			models: { ...current.models, standard: saved },
			limits: { ...current.limits, standard: limit },
		}
		answers = [...cardFrom(reported), ...cardFrom(reported)]
		await start().explain(cardInput, standard)

		expect(await errorOf(start().explain(cardInput, standard))).toMatchObject({
			failure: { kind: 'rate_limited', resetsAt },
			message: `The configured ${window} limit for ${saved} is reached`,
		})
		expect(sent.map((request) => modelOf(request))).toEqual(
			Array.from({ length: 2 }, () => saved.replace('models/', '')),
		)
		expect(db.select().from(engineRuns).all()).toMatchObject([
			{ outcome: 'ok', model: reported },
			{ outcome: 'rate_limited', model: saved },
		])
	})

	it('keep a card that Google limits after its first request in the count after a restart', async () => {
		current = { ...current, limits: { ...current.limits, standard: oneCardADay } }
		answers = [recorded(explainFacts), recorded(quotaExceeded)]

		expect(await errorOf(start().explain(cardInput, standard))).toMatchObject({
			message: 'Gemini is rate limited',
		})
		expect(await errorOf(start().explain(cardInput, standard))).toMatchObject({
			failure: { kind: 'rate_limited', resetsAt: midnight },
		})
		expect(sent).toHaveLength(2)
	})

	it('share one count between tiers set to the retired name and to its replacement', async () => {
		current = {
			...current,
			models: { ...current.models, standard: 'gemini-2.5-flash', deep: 'gemini-3.5-flash-lite' },
			limits: { ...current.limits, deep: oneCardADay },
		}
		answers = cardFrom('gemini-3.5-flash-lite')

		const engine = start()

		await engine.explain(cardInput, standard)

		expect(await errorOf(engine.explain(cardInput, deep))).toMatchObject({ kind: 'rate_limited' })
		expect(await errorOf(start().explain(cardInput, deep))).toMatchObject({ kind: 'rate_limited' })
	})

	describe('with runs from before the restart', () => {
		const limit = { perMinute: null, perDay: 4 }

		beforeEach(() => {
			current = {
				...current,
				models: { ...current.models, standard: 'gemini-2.5-flash' },
				limits: { ...current.limits, standard: limit },
			}
			answers = cardFrom('gemini-3.5-flash-lite')
		})

		it('count the runs recorded under either name together', async () => {
			const runs = engineRunRowFactory.transient({ db }).params({ task: 'explain' })

			await runs.create({ model: 'gemini-2.5-flash' })
			await runs.create({ model: 'gemini-3.5-flash-lite' })

			expect(await errorOf(start().explain(cardInput, standard))).toMatchObject({
				failure: { kind: 'rate_limited', resetsAt: midnight },
			})
		})

		it('leave out other models and the day before midnight Pacific', async () => {
			const runs = engineRunRowFactory.transient({ db }).params({ task: 'explain' })

			await runs.createList(2, { model: 'gemini-2.5-flash-lite' })
			await runs.createList(2, { model: 'gemini-3.8-flash' })
			await runs.createList(2, {
				model: 'gemini-3.5-flash-lite',
				startedAt: new Date('2026-12-31T07:59:59Z'),
			})

			expect(await start().explain(cardInput, standard)).toMatchObject({
				model: 'gemini-3.5-flash-lite',
			})
		})
	})
})
