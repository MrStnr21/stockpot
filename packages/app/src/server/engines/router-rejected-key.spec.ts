// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { describe, expect, it, mock } from 'bun:test'
import { cardFactories } from '#tests/factories/cards'
import { cardInputFactory } from '#tests/factories/engine-input'
import { agentCommand, configuredSettingsFactory } from '#tests/factories/settings'
import { createTestDb } from '#tests/setup/db'
import { errorOf } from '#tests/setup/engines'
import type * as v from 'valibot'

import { EngineError, parseOutput, type Engine, type OutputFormat } from './contract'
import { createRouter } from './router'
import type { EngineId } from './settings'

const { db } = await createTestDb()

const { engines } = configuredSettingsFactory.build()

const auth = new EngineError({ kind: 'auth' }, 'The key was rejected')

const timeout = new EngineError({ kind: 'timeout', afterMs: 1000 }, 'No answer in time')

const invalid = new EngineError({ kind: 'invalid', issues: ['summary'] }, 'Invalid answer')

const limited = new EngineError({ kind: 'rate_limited', resetsAt: new Date() }, 'At its limit')

function fakeEngine(id: EngineId, failure: Error | null) {
	const called = mock(() => {
		// Count the calls that would reach the engine.
	})

	async function run<TSchema extends v.GenericSchema>(input: { output: OutputFormat<TSchema> }) {
		called()

		if (failure !== null) {
			throw failure
		}

		const output = parseOutput(input.output, cardFactories.technology[2].build())

		return { output, engine: id, model: null, searchSuggestions: null, elapsedMs: 0 }
	}

	const engine: Engine = { id, explain: run, research: run, suggest: run }

	return { engine, called }
}

function route(first: Error, second: Error | null, third?: Error) {
	const primary = fakeEngine('gemini', first)
	const fallback = fakeEngine('openai-compatible', second)
	const last = fakeEngine('agent-command', third ?? null)

	const router = createRouter({
		db,
		settings: () => ({
			engines,
			routing: { categories: {}, fallbackOrder: ['gemini', 'openai-compatible', 'agent-command'] },
		}),
		agentCommand: third === undefined ? null : agentCommand(),
		build: () => ({
			gemini: primary.engine,
			'openai-compatible': fallback.engine,
			'agent-command': last.engine,
		}),
	})

	return {
		answer: router.explain(cardInputFactory.build(), { categoryId: 1 }),
		primary,
		fallback,
		last,
	}
}

describe('createRouter', () => {
	it.each([
		['times out', timeout],
		['throws an unexpected error', new Error('The engine exited')],
	] as const)('reports the primary rejection when the fallback %s', async (_name, failure) => {
		const { answer, primary, fallback } = route(auth, failure)

		expect(await errorOf(answer)).toBe(auth)
		expect(primary.called).toHaveBeenCalledTimes(1)
		expect(fallback.called).toHaveBeenCalledTimes(1)
	})

	it('reports the primary rejection and stops when a fallback gives an invalid answer', async () => {
		const { answer, last } = route(auth, invalid, timeout)

		expect(await errorOf(answer)).toBe(auth)
		expect(last.called).not.toHaveBeenCalled()
	})

	it('reports the fallback timeout when the primary was limited', async () => {
		const { answer } = route(limited, timeout)

		expect(await errorOf(answer)).toBe(timeout)
	})

	it('reports a primary timeout without trying the fallback', async () => {
		const { answer, fallback } = route(timeout, auth)

		expect(await errorOf(answer)).toBe(timeout)
		expect(fallback.called).not.toHaveBeenCalled()
	})

	it('returns a finished card when the fallback answers after a primary rejection', async () => {
		const { answer } = route(auth, null)

		expect(await answer).toMatchObject({ engine: 'openai-compatible', draft: false })
	})
})
