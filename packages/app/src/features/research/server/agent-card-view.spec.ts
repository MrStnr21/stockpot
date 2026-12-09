// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { describe, expect, it } from 'bun:test'
import { sourceFactory } from '#tests/factories/cards'
import { explanationRowFactory } from '#tests/factories/explanations'
import { noteRowFactory } from '#tests/factories/notes'
import { createTestDb } from '#tests/setup/db'

import { readAgentCards } from './agent-card-view'

describe('the MCP card view', () => {
	it('reads the newest public card per depth by time then id, with its provenance', async () => {
		const { db } = await createTestDb()
		const capturedAt = new Date('2026-03-08T05:00:00Z')
		const note = await noteRowFactory.transient({ db }).create()
		const cards = explanationRowFactory.transient({ db }).params({ noteId: note.id })
		await cards.create({ createdAt: capturedAt })

		const body = { summary: 'Newest first card' }

		const newest = await cards.create({
			createdAt: capturedAt,
			engine: 'mcp',
			body,
			sources: sourceFactory.buildList(1),
		})

		await cards.create({ createdAt: new Date(capturedAt.getTime() - 1) })
		await cards.create({ depth: 2, isDraft: true, isUncertain: true })

		expect(readAgentCards(db, note.id)).toMatchObject([
			{
				depth: 1,
				body,
				sources: newest.sources,
				writtenBy: 'mcp',
				createdAt: capturedAt.toISOString(),
			},
			{ depth: 2, uncertain: true, draft: true, writtenBy: 'engine' },
		])
	})
})
