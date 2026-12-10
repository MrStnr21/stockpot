// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { describe, expect, it } from 'bun:test'
import { cardInputFactory, suggestInputFactory } from '#tests/factories/engine-input'
import { configuredSettingsFactory } from '#tests/factories/settings'
import { createTestDb } from '#tests/setup/db'
import { errorOf } from '#tests/setup/engines'

import { EngineError, type Engine } from './contract'
import { isNoEngineMessage, NoEngineError } from './no-engine'
import { createRouter, type Router, type RouterSettings } from './router'
import { defaultEngines, defaultRouting, type EngineId } from './settings'

const { db } = await createTestDb()

function start(settings: RouterSettings, primary?: Engine, fallback?: Engine) {
	return createRouter({
		db,
		settings: () => settings,
		agentCommand: null,
		build: () => ({
			'agent-command': null,
			gemini: primary ?? null,
			'openai-compatible': fallback ?? null,
		}),
	})
}

function rejectingEngine(id: EngineId, error: EngineError): Engine {
	async function reject(): Promise<never> {
		throw error
	}

	return { id, explain: reject, research: reject, suggest: reject }
}

describe('createRouter', () => {
	it.each([
		['explain', async (router) => router.explain(cardInputFactory.build(), { categoryId: 1 })],
		[
			'research',
			async (router) =>
				router.research({ ...cardInputFactory.build(), task: 'research' }, { categoryId: 1 }),
		],
		['suggest', async (router) => router.suggest(suggestInputFactory.build())],
	] as const satisfies readonly [string, (router: Router) => Promise<object>][])(
		'reports the missing engine for %s',
		async (task, run) => {
			const router = start({ engines: defaultEngines(), routing: defaultRouting() })
			const error = await errorOf(run(router))

			expect(error).toBeInstanceOf(NoEngineError)
			expect(error.message).toBe(
				`No engine is configured for ${task}. Set one up on the Engines page in Settings.`,
			)
		},
	)

	it('reports the missing engine when the route and saved order omit both configured engines', async () => {
		const { engines, routing } = configuredSettingsFactory.build()
		const router = start({ engines, routing: { ...routing, fallbackOrder: ['agent-command'] } })
		const error = await errorOf(router.explain(cardInputFactory.build(), { categoryId: 3 }))

		expect(error).toBeInstanceOf(NoEngineError)
	})

	it('keeps the primary auth error when both configured engines reject their keys', async () => {
		const { engines } = configuredSettingsFactory.build()
		const firstError = new EngineError({ kind: 'auth' }, 'The first key was rejected')
		const secondError = new EngineError({ kind: 'auth' }, 'The second key was rejected')

		const router = start(
			{ engines, routing: defaultRouting() },
			rejectingEngine('gemini', firstError),
			rejectingEngine('openai-compatible', secondError),
		)

		const error = await errorOf(router.explain(cardInputFactory.build(), { categoryId: 1 }))

		expect(error).toBe(firstError)
	})

	describe('isNoEngineMessage', () => {
		it.each([
			['No engine is configured for research. Set one up on the Engines page in Settings.', true],
			['No engine is configured for explain', true],
			[null, false],
			['The engine failed: timeout', false],
		])('recognizes %p as a missing engine: %p', (message, expected) => {
			expect(isNoEngineMessage(message)).toBe(expected)
		})
	})
})
