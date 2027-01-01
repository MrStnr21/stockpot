// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import type { Database } from 'bun:sqlite'
import { afterEach, beforeEach, describe, expect, it, mock, spyOn } from 'bun:test'
import { categoryRowFactory } from '#tests/factories/categories'
import { configuredSettingsFactory } from '#tests/factories/settings'
import { signedInInstance, type SignedInInstance } from '#tests/setup/auth'
import { createTestDb, type TestDb } from '#tests/setup/db'
import { jobRows } from '#tests/setup/jobs'
import { postShortcut, shortcutTestOrigin } from '#tests/setup/shortcut'
import * as v from 'valibot'

import { createSuggester } from '#/features/capture/server/suggest'
import * as services from '#/instance'
import * as instance from '#/server/db/instance'
import { notes } from '#/server/db/schema/notes'
import { createRouter } from '#/server/engines/router'

const menuAnswer = v.object({
	kind: v.literal('menu'),
	items: v.array(v.string()),
	steps: v.record(v.string(), v.string()),
})

describe('Shortcut menus from the route', () => {
	let db: TestDb
	let sqlite: Database
	let signedIn: SignedInInstance
	let categoryId: number

	beforeEach(async () => {
		;({ db, sqlite } = await createTestDb())
		signedIn = signedInInstance(db, shortcutTestOrigin)
		spyOn(instance, 'instanceDb').mockResolvedValue(db)

		const router = createRouter({
			db,
			settings: () => configuredSettingsFactory.build(),
			agentCommand: null,
			build: () => ({ gemini: null, 'agent-command': null, 'openai-compatible': null }),
		})

		spyOn(services, 'instanceSuggester').mockResolvedValue(createSuggester({ router }))
		;({ id: categoryId } = await categoryRowFactory
			.transient({ db })
			.create({ name: 'Node.js 22.1' }))
	})

	afterEach(() => {
		mock.restore()
		sqlite.close()
	})

	async function post(step: string | null) {
		return postShortcut(signedIn, JSON.stringify({ v: 1, input: 'Kafka', url: null, step }))
	}

	async function menuFrom(step: string | null) {
		const response = await post(step)

		return v.parse(menuAnswer, await response.json())
	}

	it('saves nothing until a category is chosen, so a cancelled menu leaves no note', async () => {
		const steps = [null, 'all:save', `menu:research:${categoryId}`, `menu:private:${categoryId}`]
		const menus = await Promise.all(steps.map(async (step) => menuFrom(step)))

		expect(menus).toHaveLength(steps.length)
		expect(db.select().from(notes).all()).toEqual([])
		expect(jobRows(db)).toEqual([])
	})

	it('saves into a category with dots in its name', async () => {
		const { items, steps } = await menuFrom('all:save')

		expect(items).toContain('Node.js 22.1')

		// The Shortcut replaces the label's dots before the lookup, as its own spec checks.
		const saved = await post(steps['Node·js 22·1'] ?? null)

		expect(await saved.json()).toMatchObject({
			kind: 'done',
			body: 'Node.js 22.1 · in tomorrow’s digest',
		})
		expect(db.select().from(notes).all()).toMatchObject([{ text: 'Kafka', categoryId }])
	})
})
