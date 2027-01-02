// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { beforeEach, describe, expect, it } from 'bun:test'
import { toJsonSchema } from '@valibot/to-json-schema'
import {
	cardInputFactory,
	privateNoteFactory,
	suggestInputFactory,
} from '#tests/factories/engine-input'
import { agentCommand, configuredSettingsFactory } from '#tests/factories/settings'
import { createTestDb } from '#tests/setup/db'
import { errorOf } from '#tests/setup/engines'
import * as v from 'valibot'

import { engineRuns } from '#/server/db/schema/jobs'

import {
	EngineError,
	parseOutput,
	type Engine,
	type EngineInput,
	type OutputFormat,
	type Redacted,
} from './contract'
import { createRouter, type Router, type RouterSettings } from './router'
import { defaultRouting } from './settings'

const cardSchema = v.strictObject({ summary: v.string() })

const output = {
	id: 'vocabulary',
	instructions: 'Explain the word.',
	schema: cardSchema,
	jsonSchema: toJsonSchema(cardSchema),
}

const word = { ...cardInputFactory.build(), output }

const idea = { ...word, task: 'research', output: { ...output, id: 'report' } } as const

const suggestion = { categories: ['technology'], senses: [], language: 'en' }

const settings: RouterSettings = {
	engines: configuredSettingsFactory.build().engines,
	routing: defaultRouting(),
}

interface Call {
	readonly engine: string
	readonly input: Redacted<EngineInput>
}

describe('router with a suggest command', () => {
	let calls: Call[]
	let failure: Error | null

	function fake(id: string): Engine {
		async function run<TSchema extends v.GenericSchema>(
			input: Redacted<EngineInput & { readonly output: OutputFormat<TSchema> }>,
		) {
			calls.push({ engine: id, input })

			if (id === 'suggest-command' && failure !== null) {
				throw failure
			}

			const answer = input.task === 'suggest' ? suggestion : { summary: 'A short answer.' }

			return {
				output: parseOutput(input.output, answer),
				engine: id,
				model: null,
				searchSuggestions: null,
				elapsedMs: 0,
			}
		}

		return { id, suggest: run, explain: run, research: run }
	}

	async function start(agent: string | null = agentCommand()): Promise<Router> {
		const { db } = await createTestDb()

		return createRouter({
			db,
			settings: () => settings,
			agentCommand: agent,
			suggestCommand: agentCommand(),
			build: () => ({
				'agent-command': fake('agent-command'),
				'suggest-command': fake('suggest-command'),
				gemini: fake('gemini'),
				'openai-compatible': fake('openai-compatible'),
			}),
		})
	}

	beforeEach(() => {
		calls = []
		failure = null
	})

	it('sends suggestions to it, and cards and reports where they went before', async () => {
		const router = await start()
		await router.suggest(suggestInputFactory.build())
		await router.explain(word, { categoryId: 1 })
		await router.research(idea, { categoryId: 1 })

		expect(calls.map(({ engine }) => engine)).toEqual(['suggest-command', 'gemini', 'gemini'])
	})

	it.each([
		new EngineError(
			{ kind: 'rate_limited', resetsAt: new Date('2026-11-20T11:00:00Z') },
			'Limited',
		),
		new EngineError({ kind: 'auth' }, 'Signed out'),
		new EngineError({ kind: 'timeout', afterMs: 3000 }, 'No answer in time'),
		new Error('The command is missing'),
	])('never passes a suggestion on to another engine after %p', async (error) => {
		failure = error
		const router = await start()

		const input = suggestInputFactory.build()

		expect(await errorOf(router.suggest(input))).toBe(error)
		expect(calls.map(({ engine }) => engine)).toEqual(['suggest-command'])
	})

	it('sends only the term of a private note', async () => {
		const note = privateNoteFactory.build()
		const router = await start()
		await router.suggest({ ...suggestInputFactory.build(), note })

		expect(calls[0]?.input).toMatchObject({
			note: { term: note.term, text: null, context: null, url: null },
		})
	})

	it('answers while the agent command is busy with a card', async () => {
		const { db } = await createTestDb()

		const engines = {
			gemini: { ...settings.engines.gemini, apiKey: null },
			'openai-compatible': { ...settings.engines['openai-compatible'], baseUrl: null },
		}

		const router = createRouter({
			db,
			settings: () => ({ engines, routing: defaultRouting() }),
			agentCommand: "sh -c 'exec sleep 30'",
			suggestCommand: `sh -c 'printf "%s" "$0"' '${JSON.stringify(suggestion)}'`,
		})

		const stop = new AbortController()
		const card = errorOf(router.explain(word, { categoryId: 1, signal: stop.signal }))
		const answer = await router.suggest(suggestInputFactory.build())
		const finished = db.select({ engine: engineRuns.engine }).from(engineRuns).all()
		stop.abort(new Error('The spec is over'))
		await card

		expect(answer).toMatchObject({ engine: 'suggest-command', output: suggestion })
		expect(finished).toEqual([{ engine: 'suggest-command' }])
	})
})
