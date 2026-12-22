// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { afterEach, beforeEach, describe, expect, it, jest } from 'bun:test'
import { sourceFactory } from '#tests/factories/cards'
import { categoryRowFactory } from '#tests/factories/categories'
import { noteRowFactory } from '#tests/factories/notes'
import { startResearch, type ResearchHarness } from '#tests/setup/research'

describe('research job source numbers', () => {
	let harness: ResearchHarness

	beforeEach(async () => {
		jest.useFakeTimers({ now: new Date('2026-11-20T10:00:00Z') })
		harness = await startResearch()
	})

	afterEach(async () => {
		await harness.runner.stop()
		jest.useRealTimers()
	})

	it('saves a report without the source numbers a dropped link would shift', async () => {
		const category = await categoryRowFactory.transient({ db: harness.db }).create({
			format: 'report',
		})

		const note = await noteRowFactory.transient({ db: harness.db }).create({
			categoryId: category.id,
		})

		const [deadSource, openSource] = sourceFactory.buildList(2)
		harness.gemini.sources = [deadSource, openSource]
		harness.gemini.report = { summary: 'Compares prices between stores. [2]' }
		harness.links.set(deadSource.url, { kind: 'dead', reason: 'HTTP 404' })

		await harness.research([note.id])

		expect(harness.cardsOf(note.id)).toMatchObject([
			{ body: { summary: 'Compares prices between stores.' }, sources: [openSource] },
		])
	})
})
