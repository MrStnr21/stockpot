// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { afterAll, beforeAll, describe, expect, it } from 'bun:test'
import { cardInputFactory } from '#tests/factories/engine-input'
import { createTestDb } from '#tests/setup/db'
import { completion, startFakeEndpoint, type FakeEndpoint } from '#tests/setup/engines'
import * as v from 'valibot'

import { deriveJsonSchema } from '#/lib/json-schema'

import { redactPrivate } from './contract'
import { createOpenAiCompatibleEngine } from './openai-compatible'
import { withoutPages, withSeenPages } from './seen-pages'

const option = v.strictObject({ name: v.string(), source: v.nullable(v.string()) })

const page = v.strictObject({ url: v.string() })

const schema = v.strictObject({ alternatives: v.array(option), sources: v.array(page) })

describe('seen pages', () => {
	let endpoint: FakeEndpoint

	beforeAll(() => {
		endpoint = startFakeEndpoint()
	})

	afterAll(async () => {
		await endpoint.stop()
	})

	it('leaves an answer that is not an object as it is', () => {
		expect([withoutPages('text'), withoutPages(null), withoutPages([1])]).toEqual([
			'text',
			null,
			[1],
		])
	})

	it('keeps a source the engine saw, and checks an option only by a page it opened', () => {
		const answer = {
			alternatives: [
				{ name: 'Opened', source: 'https://a.example/docs#top' },
				{ name: 'Found', source: 'https://b.example/' },
				{ name: 'Made up', source: 'https://c.example/' },
			],
			sources: [{ url: 'https://b.example' }, { url: 'https://c.example/' }],
		}

		const pages = [
			{ uri: 'https://a.example/docs/', isOpened: true },
			{ uri: 'https://b.example/', isOpened: false },
		]

		expect(withSeenPages(answer, pages)).toEqual({
			alternatives: [
				{ name: 'Opened', source: 'https://a.example/docs#top' },
				{ name: 'Found', source: null },
				{ name: 'Made up', source: null },
			],
			sources: [{ url: 'https://b.example' }],
		})
	})

	it('marks an answer uncertain when it cited only pages the engine never saw', () => {
		const [seen, madeUp] = [{ url: 'https://a.example/' }, { url: 'https://b.example/' }]
		const pages = [{ uri: seen.url, isOpened: true }]

		const answers = [[madeUp], [seen, madeUp], []].map((sources) =>
			withSeenPages({ sources, uncertain: false }, pages),
		)

		expect(answers).toEqual([
			{ sources: [], uncertain: true },
			{ sources: [seen], uncertain: false },
			{ sources: [], uncertain: false },
		])
	})

	it('keeps an engine that cannot search from claiming pages it never opened', async () => {
		const { db } = await createTestDb()
		const url = 'https://podman.io/'
		const card = { alternatives: [{ name: 'Podman', source: url }], sources: [{ url }] }
		endpoint.respond = async () => completion({ content: JSON.stringify(card) })

		const engine = createOpenAiCompatibleEngine({
			db,
			settings: () => ({
				baseUrl: new URL('/v1', endpoint.url).href,
				apiKey: null,
				models: { fast: null, standard: 'model-a', deep: null },
			}),
		})

		const input = redactPrivate({
			...cardInputFactory.build(),
			depth: 1,
			output: { id: 'card', instructions: '', schema, jsonSchema: deriveJsonSchema(schema) },
		})

		const { output } = await engine.explain(input, { tier: 'standard', timeoutMs: 10_000 })

		expect(output).toEqual({ alternatives: [{ name: 'Podman', source: null }], sources: [] })
	})
})
