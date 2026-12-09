// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import type { Database } from 'bun:sqlite'
import { afterEach, beforeEach, describe, expect, it, mock, spyOn } from 'bun:test'
import { categoryRowFactory } from '#tests/factories/categories'
import { explanationRowFactory } from '#tests/factories/explanations'
import { noteRowFactory } from '#tests/factories/notes'
import { configuredSettingsFactory } from '#tests/factories/settings'
import { termRowFactory } from '#tests/factories/terms'
import { signedInInstance, type SignedInInstance } from '#tests/setup/auth'
import { createTestDb, type TestDb } from '#tests/setup/db'
import { fakeEngine } from '#tests/setup/fake-engine'
import { jobRows } from '#tests/setup/jobs'
import {
	postShortcut,
	shortcutTestOrigin,
	type ShortcutRequestOptions,
} from '#tests/setup/shortcut'
import { eq } from 'drizzle-orm'
import * as v from 'valibot'

import { createSuggester } from '#/features/capture/server/suggest'
import * as services from '#/instance'
import { config } from '#/server/config'
import * as instance from '#/server/db/instance'
import { categories, notes } from '#/server/db/schema/notes'
import type { EngineNote } from '#/server/engines/contract'
import { createRouter } from '#/server/engines/router'
import * as jobsRunner from '#/server/jobs/runner'

const capture = { v: 1, input: 'Kafka', url: 'https://example.test/article', step: null }

const longInput = 'x'.repeat(300)

interface TestBody {
	readonly v: number
	readonly input: string | readonly string[]
	readonly url: string | null
	readonly step: string | null
}

const doneAnswer = v.object({
	v: v.literal(1),
	kind: v.literal('done'),
	title: v.string(),
	body: v.string(),
	open: v.nullable(v.string()),
})

async function doneFrom(response: Response) {
	return v.parse(doneAnswer, await response.json())
}

describe('POST /api/shortcut', () => {
	let db: TestDb
	let sqlite: Database
	let signedIn: SignedInInstance
	let categoryId: number
	let engineInputs: EngineNote[]

	beforeEach(async () => {
		;({ db, sqlite } = await createTestDb())
		signedIn = signedInInstance(db, shortcutTestOrigin)
		spyOn(instance, 'instanceDb').mockResolvedValue(db)

		const category = await categoryRowFactory.transient({ db }).create({ name: 'Test category' })

		categoryId = category.id
		engineInputs = []

		const engine = fakeEngine({
			clock: { ms: 0 },
			received: engineInputs,
			reply: () => ({
				delayMs: 0,
				answer: { categories: [String(categoryId)], senses: [], language: 'en' },
			}),
		})

		const router = createRouter({
			db,
			settings: () => configuredSettingsFactory.build(),
			agentCommand: null,
			build: () => ({ gemini: engine, 'agent-command': null, 'openai-compatible': null }),
		})

		spyOn(services, 'instanceSuggester').mockResolvedValue(createSuggester({ router }))
	})

	afterEach(() => {
		mock.restore()
		sqlite.close()
	})

	async function post(body: TestBody = capture, options: ShortcutRequestOptions = {}) {
		return postShortcut(signedIn, JSON.stringify(body), options)
	}

	it('takes two device requests to save a selection and its URL', async () => {
		const { token } = signedIn.auth.devices.create('Shortcut')
		const menu = await post(capture, { bearer: token })

		expect([menu.status, menu.headers.get('cache-control'), await menu.json()]).toMatchObject([
			200,
			'no-store',
			{ v: 1, kind: 'menu', steps: { 'Test category': `save:save:${categoryId}` } },
		])

		const saved = await post({ ...capture, step: `save:save:${categoryId}` }, { bearer: token })

		expect([saved.status, saved.headers.get('cache-control'), await saved.json()]).toEqual([
			200,
			'no-store',
			{
				v: 1,
				kind: 'done',
				title: 'Saved: Kafka',
				body: 'Test category · in tomorrow’s digest',
				open: null,
			},
		])
		expect(db.select().from(notes).all()).toMatchObject([
			{ text: 'Kafka', url: capture.url, source: 'shortcut', isPrivate: false, categoryId },
		])
		expect(engineInputs).toHaveLength(1)
	})

	it('accepts an owner session and saves a private note after a redacted first suggestion', async () => {
		const selection = { ...capture, input: `KAFKA!${' '.repeat(994)}A private selection` }

		const first = await post(selection)
		const submenu = await post({ ...selection, step: `menu:private:${categoryId}` })
		const privateSave = await post({ ...selection, step: `save:private:${categoryId}` })

		expect([first.status, submenu.status, privateSave.status]).toEqual([200, 200, 200])
		expect(await privateSave.json()).toMatchObject({
			kind: 'done',
			body: 'Only the term goes to the engine',
		})
		expect(db.select().from(notes).all()).toMatchObject([
			{ context: 'A private selection', url: selection.url, isPrivate: true },
		])
		expect(engineInputs).toEqual([
			{ term: 'kafka', text: null, context: null, url: null, isPrivate: true },
		])
	})

	it('rejects unsupported media and bodies over 32 KiB before suggesting', async () => {
		const wrongMedia = await post(capture, { mediaType: 'text/plain' })
		const oversized = await post({ ...capture, input: '界'.repeat(11_000) })

		expect([wrongMedia.status, oversized.status]).toEqual([415, 413])
		expect(engineInputs).toEqual([])
	})

	it.each([
		{ v: 2 },
		{ input: [] },
		{ input: '  ', url: 'mailto:team@example.test' },
		{ input: 'x'.repeat(12_001) },
		{ url: 'x'.repeat(2049) },
		{ step: 'save:save:1.2' },
	])('returns 400 for invalid protocol fields', async (fields) => {
		const response = await post({ ...capture, ...fields })

		expect(response.status).toBe(400)
		expect(engineInputs).toEqual([])
	})

	it.each([
		['the same term', 'Kafka', [null, null]],
		['the same selection', 'x'.repeat(1000), [' first', ' first']],
		['different tails', 'x'.repeat(1000), [' first', ' second']],
	] as const)('preserves captures for %s', async (_case, text, tails) => {
		const step = `save:save:${categoryId}`
		const contexts = [...new Set<string | null>(tails)]

		const replies = await Promise.all(
			tails.map(async (tail) => post({ ...capture, input: text + (tail ?? ''), step })),
		)

		const banners = await Promise.all(replies.map(async (reply) => doneFrom(reply)))
		const merged = banners.filter(({ body }) => body === 'Added to the note you saved earlier')
		const saved = db.select().from(notes).orderBy(notes.context).all()

		expect(replies.map(({ status }) => status)).toEqual([200, 200])
		expect(saved.map(({ context }) => context)).toEqual(contexts)
		expect(merged).toHaveLength(2 - contexts.length)
	})

	it('queues one research job when a long selection is replayed', async () => {
		const job = await services.instanceResearchJob()
		spyOn(jobsRunner, 'currentRunner').mockReturnValue(jobsRunner.createRunner({ db, jobs: [job] }))

		const body = { ...capture, input: longInput, step: `save:research:${categoryId}` }
		const replies = await Promise.all([post(body), post(body)])

		const researching = { kind: 'done', body: 'You’ll get a notification when the card is ready' }

		expect(await Promise.all(replies.map(async (reply) => doneFrom(reply)))).toMatchObject([
			researching,
			researching,
		])
		expect(db.select().from(notes).all()).toHaveLength(1)
		expect(jobRows(db)).toMatchObject([{ kind: 'research', status: 'queued' }])
	})

	it('keeps an archived replay archived when the caller chooses Research now', async () => {
		await noteRowFactory.transient({ db }).create({
			source: 'shortcut',
			status: 'archived',
			text: longInput,
			context: null,
			url: capture.url,
		})

		const step = `save:research:${categoryId}`
		const research = spyOn(services, 'instanceResearchNow')

		const response = await post({ ...capture, input: longInput, step })

		expect(response.status).toBe(200)
		expect(db.select().from(notes).all()).toMatchObject([{ status: 'archived' }])
		expect(research).not.toHaveBeenCalled()
	})

	it('keeps the note when research is unavailable', async () => {
		const response = await post({ ...capture, step: `save:research:${categoryId}` })

		expect([response.status, await response.json()]).toMatchObject([
			200,
			{ title: 'Saved: Kafka', body: 'Research could not start. The note is saved.' },
		])
		expect(db.select().from(notes).all()).toHaveLength(1)
		expect(jobRows(db)).toEqual([])
	})

	it('opens a shown note at the configured origin and saves a repeat in a new note', async () => {
		const { id: termId } = await termRowFactory
			.transient({ db })
			.create({ term: 'kafka', categoryId })

		const shown = await noteRowFactory.transient({ db }).create({
			termId,
			categoryId,
			text: 'Kafka',
			status: 'read',
			firstShownAt: new Date(2026, 10, 12),
		})

		await explanationRowFactory.transient({ db }).create({ termId, noteId: shown.id })

		const first = await post()

		expect(await first.json()).toMatchObject({
			prompt: 'Already seen: Kafka\nTest category · read 12 Nov',
			steps: { 'Open card': `open:${shown.id}`, 'Save as repeat': `repeat:${categoryId}` },
		})

		const open = await post({ ...capture, step: `open:${shown.id}` })

		expect(await open.json()).toMatchObject({
			kind: 'done',
			open: new URL(`/notes/${shown.id}`, config.publicOrigin).href,
		})

		const repeat = await post({ ...capture, step: `repeat:${categoryId}` })

		expect(await repeat.json()).toMatchObject({ title: 'Saved as a repeat: Kafka', open: null })
		expect(db.select().from(notes).all()).toHaveLength(2)
	})

	it('returns the clipboard fallback for removed categories and deleted notes', async () => {
		const note = await noteRowFactory.transient({ db }).create({ deletedAt: new Date() })
		db.delete(categories).where(eq(categories.id, categoryId)).run()

		const replies = await Promise.all(
			[`menu:private:${categoryId}`, `save:save:${categoryId}`, `open:${note.id}`].map(
				async (step) => post({ ...capture, step }),
			),
		)

		expect(replies.map(({ status }) => status)).toEqual([200, 200, 200])

		const stale = {
			v: 1,
			kind: 'done',
			title: 'Not saved',
			body: 'Your categories changed. The text is on your clipboard; run the Shortcut again.',
			open: null,
		} as const

		expect(await Promise.all(replies.map(async (reply) => doneFrom(reply)))).toEqual([
			stale,
			stale,
			stale,
		])
	})
})
