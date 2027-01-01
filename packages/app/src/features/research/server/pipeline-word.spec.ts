// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { afterEach, beforeEach, describe, expect, it, jest } from 'bun:test'
import { sourceFactory } from '#tests/factories/cards'
import { categoryRowFactory } from '#tests/factories/categories'
import { noteRowFactory } from '#tests/factories/notes'
import { storeCard } from '#tests/setup/deeper'
import { startResearch, type ResearchHarness } from '#tests/setup/research'

describe('research job for a word', () => {
	let harness: ResearchHarness

	beforeEach(async () => {
		jest.useFakeTimers({ now: new Date('2026-11-20T10:00:00Z') })
		harness = await startResearch()
	})

	afterEach(async () => {
		await harness.runner.stop()
		jest.useRealTimers()
	})

	async function wordNote() {
		const category = await categoryRowFactory.transient({ db: harness.db }).create({
			format: 'vocabulary',
		})

		return noteRowFactory.transient({ db: harness.db }).create({ categoryId: category.id })
	}

	it('saves a card without sources as the engine flagged it', async () => {
		const [sure, unsure] = [await wordNote(), await wordNote()]

		await harness.research([sure.id])
		harness.gemini.word = { uncertain: true }
		await harness.research([unsure.id])

		expect(harness.cardsOf(sure.id)).toMatchObject([{ sources: [], isUncertain: false }])
		expect(harness.cardsOf(unsure.id)).toMatchObject([{ sources: [], isUncertain: true }])
	})

	it('saves an uncertain card when the source it cites is dead', async () => {
		const note = await wordNote()
		const source = sourceFactory.build()
		harness.gemini.sources = [source]
		harness.links.set(source.url, { kind: 'dead', reason: 'HTTP 404' })

		await harness.research([note.id])

		expect(harness.cardsOf(note.id)).toMatchObject([{ sources: [], isUncertain: true }])
	})

	it('saves a deeper level without sources as the engine flagged it', async () => {
		const note = await wordNote()
		await storeCard(harness.db, { noteId: note.id, depth: 1, format: 'vocabulary' })

		await harness.deepen(note.id, 2)

		expect(harness.cardsOf(note.id)).toMatchObject([
			{ depth: 1 },
			{ depth: 2, sources: [], isUncertain: false },
		])
	})
})
