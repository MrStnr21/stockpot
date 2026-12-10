// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { describe, expect, it } from 'bun:test'
import { toJsonSchema } from '@valibot/to-json-schema'
import { cardInputFactory, suggestInputFactory } from '#tests/factories/engine-input'
import { agentCommand, configuredSettingsFactory } from '#tests/factories/settings'
import { createTestDb } from '#tests/setup/db'
import * as v from 'valibot'

import {
	parseOutput,
	type EngineInput,
	type JsonValue,
	type OutputFormat,
	type Redacted,
} from './contract'
import { createRouter, resolveRoute, type RouterSettings } from './router'
import { defaultEngines, defaultRouting, type EngineId } from './settings'

const { db } = await createTestDb()

const schema = v.strictObject({ summary: v.string() })

const glossary: OutputFormat<typeof schema> = {
	id: 'technology',
	instructions: 'Explain the term in one sentence.',
	schema,
	jsonSchema: toJsonSchema(schema),
}

const card = { ...cardInputFactory.build(), output: glossary }

const report = { ...card, task: 'research', output: { ...glossary, id: 'report' } } as const

async function run<TSchema extends v.GenericSchema>(
	input: Redacted<EngineInput & { readonly output: OutputFormat<TSchema> }>,
) {
	const answer: JsonValue =
		input.task === 'suggest'
			? { categories: ['technology'], senses: [], language: 'en' }
			: { summary: 'A JavaScript runtime.' }

	return {
		output: parseOutput(input.output, answer),
		engine: 'agent-command' as const satisfies EngineId,
		model: null,
		searchSuggestions: null,
		elapsedMs: 0,
	}
}

const agent = { id: 'agent-command' as const, suggest: run, explain: run, research: run }

describe('router with a sole configured engine', () => {
	it.each([
		['on a new instance', defaultRouting()],
		[
			'with a saved category route to an unconfigured engine',
			{
				categories: { '1': { engine: 'openai-compatible', tier: 'deep' } },
				fallbackOrder: ['gemini', 'openai-compatible'],
			},
		],
	] satisfies [string, RouterSettings['routing']][])(
		'uses the agent command for every task %s',
		async (_scenario, routing) => {
			const router = createRouter({
				db,
				settings: () => ({ engines: defaultEngines(), routing }),
				agentCommand: agentCommand(),
				build: () => ({ 'agent-command': agent, gemini: null, 'openai-compatible': null }),
			})

			const options = { categoryId: 1 }
			const explanation = await router.explain(card, options)
			const research = await router.research(report, options)
			const suggestion = await router.suggest(suggestInputFactory.build())

			expect([explanation.engine, research.engine, suggestion.engine]).toEqual([
				'agent-command',
				'agent-command',
				'agent-command',
			])
		},
	)

	it('respects a saved order that leaves out one of two configured engines', () => {
		const { engines } = configuredSettingsFactory.build()
		const routing: RouterSettings['routing'] = { ...defaultRouting(), fallbackOrder: ['gemini'] }
		const request = { task: 'explain', format: 'technology', categoryId: 1 } as const

		expect(resolveRoute(request, { engines, routing }, null)).toEqual({
			tier: 'standard',
			path: ['gemini'],
		})
	})
})
