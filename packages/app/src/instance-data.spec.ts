// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { $ } from 'bun'
import { afterEach, beforeEach, describe, expect, it, setSystemTime, spyOn } from 'bun:test'
import { faker } from '@faker-js/faker'
import { categoryRowFactory } from '#tests/factories/categories'
import { digestItemRowFactory, digestRowFactory } from '#tests/factories/digests'
import { explanationRowFactory } from '#tests/factories/explanations'
import { engineRunRowFactory, jobRowFactory } from '#tests/factories/jobs'
import { noteRowFactory } from '#tests/factories/notes'
import { configuredSettingsFactory } from '#tests/factories/settings'
import { aliasRowFactory, termRowFactory } from '#tests/factories/terms'
import { signedInInstance } from '#tests/setup/auth'
import { createTestDb, type TestDb } from '#tests/setup/db'
import * as v from 'valibot'

import { updateSettings } from '#/features/settings/server'
import * as instance from '#/server/db/instance'
import { owner } from '#/server/db/schema/auth'
import { engineRuns, jobs } from '#/server/db/schema/jobs'
import { createDataExport } from '#/server/owner-data/export'
import type { ImportError } from '#/server/owner-data/import'

import { importInstanceData } from './instance-data'

const noteRow = v.looseObject({ id: v.number() })

const settingRow = v.looseObject({ key: v.string(), value: v.unknown() })

const explanationRow = v.looseObject({ id: v.number() })

const wireTables = v.looseObject({
	notes: v.array(noteRow),
	settings: v.array(settingRow),
	explanations: v.array(explanationRow),
})

const wireDocument = v.looseObject({ tables: wireTables })

type WireDocument = v.InferOutput<typeof wireDocument>

describe('importInstanceData', () => {
	let source: Awaited<ReturnType<typeof createTestDb>>
	let target: Awaited<ReturnType<typeof createTestDb>>
	let dataDir: string

	async function download(db: TestDb) {
		const { body } = await createDataExport({ db, dataDir })

		return new Response(body).text()
	}

	async function expectUnchanged(document: WireDocument, code: ImportError['code']) {
		const before = await download(target.db)
		const restoring = importInstanceData(document)

		await expect(restoring).rejects.toMatchObject({ name: 'ImportError', code })
		await restoring.catch(() => null)

		expect(await download(target.db)).toBe(before)
	}

	beforeEach(async () => {
		setSystemTime(new Date('2026-12-04T10:00:00.000Z'))
		const created = await $`mktemp -d /tmp/stockpot-PUB-6-import.XXXXXXXX`.text()

		dataDir = created.trim()
		source = await createTestDb()
		target = await createTestDb()
		spyOn(instance, 'instanceDb').mockResolvedValue(target.db)
	})

	afterEach(async () => {
		setSystemTime()
		spyOn(instance, 'instanceDb').mockRestore()
		source.sqlite.close()
		target.sqlite.close()
		await $`rm -rf ${dataDir}`.quiet()
	})

	it('round-trips every owner table, omits secrets and job links, and rebuilds card search', async () => {
		const { db } = source
		const category = await categoryRowFactory.transient({ db }).create()
		const term = await termRowFactory.transient({ db }).create({ categoryId: category.id })
		await aliasRowFactory.transient({ db }).create({ termId: term.id })

		const privateNote = await noteRowFactory
			.transient({ db })
			.create({ termId: term.id, isPrivate: true })

		await noteRowFactory.transient({ db }).create({ deletedAt: new Date() })

		const cardWord = faker.string.alpha({ length: 18 })
		await explanationRowFactory.transient({ db }).create({
			noteId: privateNote.id,
			body: { summary: cardWord, example: { constructor: faker.word.noun() } },
			sources: [{ title: faker.lorem.words(2), url: faker.internet.url() }],
		})
		const digest = await digestRowFactory.transient({ db }).create()
		await digestItemRowFactory.transient({ db }).create({
			digestId: digest.id,
			noteId: privateNote.id,
			position: 0,
		})
		const { engines, ...otherSettings } = configuredSettingsFactory.build()
		updateSettings(db, { ...otherSettings, engines })
		const job = await jobRowFactory.transient({ db }).create()
		await engineRunRowFactory.transient({ db }).create({ jobId: job.id })
		signedInInstance(target.db, 'http://localhost:4321')
		const retainedJob = await jobRowFactory.transient({ db: target.db }).create()

		const bytes = await download(db)
		expect(bytes.includes(engines.gemini.apiKey ?? '')).toBe(false)
		expect(bytes.includes(engines['openai-compatible'].apiKey ?? '')).toBe(false)
		expect(bytes.includes('"apiKey"')).toBe(false)
		await importInstanceData(JSON.parse(bytes))

		expect(await download(target.db)).toBe(bytes)
		expect(target.db.select({ jobId: engineRuns.jobId }).from(engineRuns).all()).toEqual([
			{ jobId: null },
		])
		expect(target.db.select().from(jobs).all()).toEqual([retainedJob])
		expect(target.db.select().from(owner).all()).toHaveLength(1)
		expect(
			target.sqlite.query('SELECT rowid FROM note_search WHERE note_search MATCH ?').all(cardWord),
		).toEqual([{ rowid: privateNote.id }])
	})

	describe('refused imports', () => {
		let document: WireDocument

		beforeEach(async () => {
			const note = await noteRowFactory.transient({ db: source.db }).create()
			await explanationRowFactory.transient({ db: source.db }).create({ noteId: note.id })
			updateSettings(source.db, { cardLanguage: 'en' })
			document = v.parse(wireDocument, JSON.parse(await download(source.db)))
		})

		it('refuses an instance with content', async () => {
			await noteRowFactory.transient({ db: target.db }).create()

			await expectUnchanged(document, 'not_empty')
		})

		it('refuses an unsupported version', async () => {
			await expectUnchanged({ ...document, version: 2 }, 'unsupported_version')
		})

		it('refuses an unknown table', async () => {
			await expectUnchanged(
				{ ...document, tables: { ...document.tables, jobs: [] } },
				'invalid_document',
			)
		})

		it('refuses an unknown column', async () => {
			const tables = {
				...document.tables,
				notes: document.tables.notes.map((row) => ({ ...row, unknown: true })),
			}

			await expectUnchanged({ ...document, tables }, 'invalid_document')
		})

		it('rolls back when a note has a dangling foreign key', async () => {
			const tables = {
				...document.tables,
				notes: document.tables.notes.map((row) => ({ ...row, termId: 100 })),
			}

			await expectUnchanged({ ...document, tables }, 'invalid_document')
		})

		it('rolls back when an id appears twice', async () => {
			const tables = {
				...document.tables,
				notes: [...document.tables.notes, ...document.tables.notes],
			}

			await expectUnchanged({ ...document, tables }, 'invalid_document')
		})

		it('rolls back when a card has no note or term', async () => {
			const tables = {
				...document.tables,
				explanations: document.tables.explanations.map((row) => ({
					...row,
					noteId: null,
					termId: null,
				})),
			}

			await expectUnchanged({ ...document, tables }, 'invalid_document')
		})

		it('refuses an invalid setting or an unknown section', async () => {
			const [section] = document.tables.settings

			await expectUnchanged(
				{ ...document, tables: { ...document.tables, settings: [{ ...section, value: 42 }] } },
				'invalid_document',
			)
			await expectUnchanged(
				{ ...document, tables: { ...document.tables, settings: [{ ...section, key: 'unused' }] } },
				'invalid_document',
			)
		})

		it('refuses an engine key supplied in an import', async () => {
			const [section] = document.tables.settings

			const settings = [
				{
					...section,
					key: 'engines',
					value: { gemini: { apiKey: faker.string.alphanumeric(30) } },
				},
			]

			await expectUnchanged(
				{ ...document, tables: { ...document.tables, settings } },
				'invalid_document',
			)
		})
	})
})
