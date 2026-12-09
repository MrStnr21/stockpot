// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { beforeEach, describe, expect, it, mock } from 'bun:test'
import {
	briefCardFactory,
	deeperCardFactory,
	handsOnCardFactory,
	sourceFactory,
} from '#tests/factories/cards'
import { categoryRowFactory } from '#tests/factories/categories'
import { explanationRowFactory } from '#tests/factories/explanations'
import { noteRowFactory } from '#tests/factories/notes'
import { termRowFactory } from '#tests/factories/terms'
import { createTestDb, type TestDb } from '#tests/setup/db'
import { eq } from 'drizzle-orm'

import { explanations } from '#/server/db/schema/explanations'
import { aliases, categories, notes, terms } from '#/server/db/schema/notes'
import type { JsonValue } from '#/server/engines/contract'
import type { LinkOutcome } from '#/server/links/open-link'

import { cardFormat } from '../shared/formats'
import { nextAgentCard, readAgentCards, saveAgentCard } from './agent-cards'

const capturedAt = new Date('2026-03-08T05:00:00Z')

describe('cards for MCP', () => {
	let db: TestDb
	let openLink: ReturnType<typeof mock<(url: string, signal: AbortSignal) => Promise<LinkOutcome>>>

	beforeEach(async () => {
		;({ db } = await createTestDb())
		openLink = mock(async () => ({ kind: 'open', status: 200 }))
	})

	async function save(noteId: number, card: JsonValue, depth: 1 | 2 | 3 = 1) {
		const { signal } = new AbortController()

		return saveAgentCard({ db, openLink, language: 'en', signal }, { noteId, depth, card })
	}

	function savedRows(noteId: number) {
		return db.select().from(explanations).where(eq(explanations.noteId, noteId)).all()
	}

	it('hides private and deleted cards, while a private term can still have a next level', async () => {
		const term = await termRowFactory.transient({ db }).create()
		const rows = noteRowFactory.transient({ db })
		const privateNote = await rows.create({ isPrivate: true, termId: term.id })
		const deleted = await rows.create({ deletedAt: capturedAt })
		const cards = explanationRowFactory.transient({ db })
		await cards.create({ noteId: privateNote.id, sources: sourceFactory.buildList(1) })
		await cards.create({ noteId: deleted.id })

		expect(readAgentCards(db, privateNote.id)).toEqual([])
		expect(readAgentCards(db, deleted.id)).toEqual([])
		expect(nextAgentCard(db, privateNote.id)).toMatchObject({ depth: 2, format: 'technology' })
		expect(nextAgentCard(db, deleted.id)).toBeNull()
		expect(await save(privateNote.id, {})).toMatchObject({
			outcome: 'exists',
			sources: { kept: 0, dropped: 0 },
			uncertain: true,
		})
	})

	it('chooses the category format for the first card and its schema and instructions', async () => {
		const category = await categoryRowFactory.transient({ db }).create({ format: 'concept' })
		const term = await termRowFactory.transient({ db }).create({ categoryId: category.id })
		const note = await noteRowFactory.transient({ db }).create({ termId: term.id })
		const format = cardFormat('concept', 1)

		expect(nextAgentCard(db, note.id)).toEqual({
			depth: 1,
			format: 'concept',
			instructions: format.instructions,
			schema: format.jsonSchema,
		})
	})

	it('keeps the first card format after a category change and rejects a skipped level', async () => {
		const category = await categoryRowFactory.transient({ db }).create({ format: 'report' })
		const note = await noteRowFactory.transient({ db }).create({ categoryId: category.id })
		const cards = explanationRowFactory.transient({ db }).params({ noteId: note.id })
		await cards.create({ format: 'brief' })

		expect(nextAgentCard(db, note.id)).toMatchObject({ depth: 2, format: 'brief' })
		expect(await save(note.id, {}, 3)).toEqual({ error: 'wrong_depth', expected: 2 })
		expect(openLink).not.toHaveBeenCalled()

		await cards.create({ depth: 2 })
		expect(nextAgentCard(db, note.id)).toMatchObject({ depth: 3, format: 'brief' })
		expect(await save(note.id, handsOnCardFactory.build({ sources: [] }), 3)).toMatchObject({
			outcome: 'saved',
			depth: 3,
			format: 'brief',
		})
		expect(nextAgentCard(db, note.id)).toBeNull()
	})

	it.each([
		['deleted', { deletedAt: capturedAt }, 'not_found'],
		['archived', { status: 'archived' }, 'archived'],
		['private without a term', { isPrivate: true }, 'private_no_term'],
	] as const)('stops before validation and I/O on a %s note', async (_label, values, error) => {
		const note = await noteRowFactory.transient({ db }).create(values)
		await explanationRowFactory.transient({ db }).create({ noteId: note.id })

		expect(nextAgentCard(db, note.id)).toBeNull()
		expect(await save(note.id, {})).toEqual({ error })
		expect(openLink).not.toHaveBeenCalled()
	})

	it('answers no_category when a first-card category cannot be resolved', async () => {
		db.delete(categories).run()
		const note = await noteRowFactory.transient({ db }).create()

		expect(nextAgentCard(db, note.id)).toBeNull()
		expect(await save(note.id, {})).toEqual({ error: 'no_category' })
		expect(await save(note.id + 1, {})).toEqual({ error: 'not_found' })
		expect(openLink).not.toHaveBeenCalled()
	})

	it('validates against the selected schema and reports paths without values or unknown keys', async () => {
		const note = await noteRowFactory.transient({ db }).create()

		const card = {
			...briefCardFactory.build(),
			uncertain: 'private-value',
			sources: [{ title: 'A source', url: 'private-url', 'private-key': true }],
		}

		const result = await save(note.id, card)

		expect(result).toEqual({
			error: 'invalid_card',
			issues: [
				'card.sources.0.url: Value does not match the card schema.',
				'card.sources.0: Unexpected field.',
				'card.uncertain: Value does not match the card schema.',
			],
		})
		expect(JSON.stringify(result)).not.toContain('private-')
		expect(openLink).not.toHaveBeenCalled()
		expect(savedRows(note.id)).toEqual([])

		const sources = Array.from({ length: 24 }, () => false)
		const capped = await save(note.id, { ...briefCardFactory.build(), sources })

		expect('issues' in capped ? capped.issues : []).toHaveLength(20)
	})

	it('writes a first card as ready, deduplicates and checks sources, and leaves the term untouched', async () => {
		const term = await termRowFactory.transient({ db }).create({ meaning: 'Original meaning' })
		const note = await noteRowFactory.transient({ db }).create({ termId: term.id })
		const kept = sourceFactory.build({ url: 'https://example.test/kept' })
		const dead = sourceFactory.build({ url: 'https://example.test/dead' })

		const redirect = sourceFactory.build({
			url: 'https://vertexaisearch.cloud.google.com/grounding-api-redirect/example',
		})

		openLink.mockImplementation(async (url) =>
			url === dead.url ? { kind: 'dead', reason: 'not found' } : { kind: 'open', status: 200 },
		)

		const card = briefCardFactory.build({
			aliases: ['Alternate term'],
			sources: [kept, dead, redirect, kept],
			uncertain: false,
		})

		expect(await save(note.id, card)).toEqual({
			outcome: 'saved',
			noteId: note.id,
			depth: 1,
			format: 'brief',
			sources: { kept: 1, dropped: 3 },
			uncertain: false,
			replacedDraft: false,
		})
		expect(openLink.mock.calls.map(([url]) => url)).toEqual([kept.url, dead.url])
		expect(savedRows(note.id)).toMatchObject([
			{
				engine: 'mcp',
				model: null,
				isDraft: false,
				promptVersion: 'mcp-1',
				searchSuggestions: null,
				sources: [kept],
				body: { sense: card.sense, aliases: card.aliases, explanation: card.explanation },
			},
		])
		const brief = db.select().from(categories).where(eq(categories.format, 'brief')).get()
		expect(db.select().from(notes).where(eq(notes.id, note.id)).get()).toMatchObject({
			status: 'ready',
			categoryId: brief?.id,
		})
		expect(db.select().from(terms).all()).toEqual([term])
		expect(db.select().from(aliases).all()).toEqual([])
	})

	it('replaces a draft, forces uncertainty without surviving sources, and answers exists on retry', async () => {
		const note = await noteRowFactory.transient({ db }).create()
		await explanationRowFactory.transient({ db }).create({
			noteId: note.id,
			isDraft: true,
			format: 'brief',
		})
		openLink.mockResolvedValue({ kind: 'refused', reason: 'unreachable' })
		const card = briefCardFactory.build({ uncertain: false })

		expect(nextAgentCard(db, note.id)).toMatchObject({ depth: 1 })
		expect(await save(note.id, card)).toMatchObject({
			outcome: 'saved',
			sources: { kept: 0, dropped: card.sources.length },
			uncertain: true,
			replacedDraft: true,
		})
		expect(savedRows(note.id)).toMatchObject([{ engine: 'mcp', isDraft: false, isUncertain: true }])
		expect(await save(note.id, card)).toMatchObject({ outcome: 'exists', replacedDraft: false })
		expect(openLink).toHaveBeenCalledTimes(card.sources.length)
	})

	it('keeps a finished engine card even if a same-depth draft is newer', async () => {
		const note = await noteRowFactory.transient({ db }).create()
		const cards = explanationRowFactory.transient({ db }).params({ noteId: note.id })
		const finished = await cards.create({ createdAt: capturedAt })
		const draft = await cards.create({ isDraft: true })

		expect(await save(note.id, briefCardFactory.build())).toMatchObject({ outcome: 'exists' })
		expect(savedRows(note.id).map(({ id }) => id)).toEqual([finished.id, draft.id])
		expect(openLink).not.toHaveBeenCalled()
	})

	it('makes a read note ready again when writing a new deeper level', async () => {
		const note = await noteRowFactory.transient({ db }).create({ status: 'read' })
		await explanationRowFactory.transient({ db }).create({ noteId: note.id })
		const card = deeperCardFactory.build({ sources: [] })

		expect(await save(note.id, card, 2)).toMatchObject({ outcome: 'saved', depth: 2 })
		expect(db.select().from(notes).where(eq(notes.id, note.id)).get()).toMatchObject({
			status: 'ready',
		})
		expect(readAgentCards(db, note.id)).toMatchObject([
			{ depth: 1, writtenBy: 'engine' },
			{ depth: 2, writtenBy: 'mcp' },
		])
	})

	it('keeps a competing finished card written while sources were checked', async () => {
		const note = await noteRowFactory.transient({ db }).create()
		openLink.mockImplementationOnce(async () => {
			await explanationRowFactory.transient({ db }).create({ noteId: note.id })

			return { kind: 'open', status: 200 }
		})

		expect(await save(note.id, briefCardFactory.build())).toMatchObject({ outcome: 'exists' })
		expect(savedRows(note.id)).toMatchObject([{ engine: 'agent-command', depth: 1 }])
	})

	it('does not save after the note is archived during link checking', async () => {
		const note = await noteRowFactory.transient({ db }).create()
		openLink.mockImplementationOnce(async () => {
			db.update(notes).set({ status: 'archived' }).where(eq(notes.id, note.id)).run()

			return { kind: 'open', status: 200 }
		})

		expect(await save(note.id, briefCardFactory.build())).toEqual({ error: 'archived' })
		expect(savedRows(note.id)).toEqual([])
	})

	it('does not save after the request is aborted during link checking', async () => {
		const note = await noteRowFactory.transient({ db }).create()
		const controller = new AbortController()
		openLink.mockImplementationOnce(async (_url, signal) => {
			controller.abort()
			signal.throwIfAborted()

			return { kind: 'open', status: 200 }
		})

		const saveAborted = saveAgentCard(
			{ db, openLink, language: 'en', signal: controller.signal },
			{ noteId: note.id, depth: 1, card: briefCardFactory.build() },
		)

		expect(await Promise.allSettled([saveAborted])).toMatchObject([
			{ status: 'rejected', reason: { name: 'AbortError' } },
		])
		expect(savedRows(note.id)).toEqual([])
	})
})
