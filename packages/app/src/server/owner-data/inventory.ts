// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { getColumns } from 'drizzle-orm'
import * as v from 'valibot'

import { browsers, devices, owner, sessions } from '#/server/db/schema/auth'
import { digestActions, digestItems, digests } from '#/server/db/schema/digests'
import { explanations } from '#/server/db/schema/explanations'
import { engineOutcomes, engineRuns, engineTasks, jobs } from '#/server/db/schema/jobs'
import { aliases, categories, notes, noteStatuses, terms } from '#/server/db/schema/notes'
import { pushKeys, pushSubscriptions } from '#/server/db/schema/push'
import { settings } from '#/server/db/schema/settings'
import { telegramUpdates } from '#/server/db/schema/telegram'
import type { JsonValue } from '#/server/engines/contract'

export const exportFormat = 'stockpot-export'

export const exportVersion = 1

const integer = v.pipe(v.number(), v.safeInteger())

const nullableInteger = v.nullable(integer)

const nullableText = v.nullable(v.string())

/** Accept the UTC spelling Date emits, including milliseconds and extended years. */
export const timestamp = v.pipe(
	v.string(),
	v.check((text) => {
		const date = new Date(text)

		return Number.isFinite(date.valueOf()) && date.toISOString() === text
	}, 'Use a UTC timestamp in the export format.'),
	v.transform((text) => new Date(text)),
)

const nullableTimestamp = v.nullable(timestamp)

const timestamps = { createdAt: timestamp, updatedAt: timestamp }

// Card bodies are opaque JSON. Read own values without dropping any JSON property names.
const jsonObject = v.custom<Readonly<Record<string, JsonValue>>>((input) => {
	if (!v.is(v.object({}), input)) {
		return false
	}

	const prototype: unknown = Object.getPrototypeOf(input)

	return (
		(prototype === Object.prototype || prototype === null) &&
		Object.values(input).every((value) => v.is(jsonValue, value))
	)
})

const jsonValue: v.GenericSchema<JsonValue> = v.lazy(() =>
	v.union([
		v.string(),
		v.pipe(v.number(), v.finite()),
		v.boolean(),
		v.null(),
		v.array(jsonValue),
		jsonObject,
	]),
)

const source = v.strictObject({
	title: v.string(),
	url: v.string(),
	supports: v.optional(v.string()),
})

const finiteNumber = v.pipe(v.number(), v.finite())

const { jobId, ...engineRunColumns } = getColumns(engineRuns)

export const redactedEngines = ['gemini', 'openai-compatible'] as const

// oxlint-disable-next-line anti-slop/no-unknown-parameters -- The SQLite JSON column is decoded and checked before use.
export function redactEngineKeys(value: unknown): JsonValue {
	const parsed = v.safeParse(jsonObject, value)

	if (!parsed.success) {
		return v.parse(jsonValue, value)
	}

	const engines = { ...parsed.output }

	for (const name of redactedEngines) {
		const section = v.safeParse(jsonObject, engines[name])

		if (section.success) {
			const publicSection = { ...section.output }
			delete publicSection.apiKey
			engines[name] = publicSection
		}
	}

	return engines
}

/** In foreign-key order. The schema defines the v1 row and converts dates for insertion. */
export const exportedTables = {
	categories: {
		table: categories,
		columns: getColumns(categories),
		row: v.strictObject({
			id: integer,
			name: v.string(),
			icon: v.string(),
			color: v.string(),
			format: v.string(),
			instructions: v.string(),
			position: integer,
			...timestamps,
		}),
	},
	terms: {
		table: terms,
		columns: getColumns(terms),
		row: v.strictObject({
			id: integer,
			term: v.string(),
			meaning: v.string(),
			categoryId: nullableInteger,
			...timestamps,
		}),
	},
	aliases: {
		table: aliases,
		columns: getColumns(aliases),
		row: v.strictObject({ alias: v.string(), termId: integer }),
	},
	notes: {
		table: notes,
		columns: getColumns(notes),
		row: v.strictObject({
			id: integer,
			text: v.string(),
			context: nullableText,
			url: nullableText,
			source: v.string(),
			categoryId: nullableInteger,
			termId: nullableInteger,
			tags: v.array(v.string()),
			status: v.picklist(noteStatuses),
			isPrivate: v.boolean(),
			firstShownAt: nullableTimestamp,
			expiresAt: nullableTimestamp,
			keptAt: nullableTimestamp,
			deletedAt: nullableTimestamp,
			...timestamps,
		}),
	},
	explanations: {
		table: explanations,
		columns: getColumns(explanations),
		row: v.strictObject({
			id: integer,
			noteId: nullableInteger,
			termId: nullableInteger,
			format: v.string(),
			depth: integer,
			language: v.string(),
			body: jsonValue,
			sources: v.array(source),
			searchSuggestions: nullableText,
			isUncertain: v.boolean(),
			isDraft: v.boolean(),
			engine: v.string(),
			model: nullableText,
			promptVersion: v.string(),
			...timestamps,
		}),
	},
	digests: {
		table: digests,
		columns: getColumns(digests),
		row: v.strictObject({
			id: integer,
			day: v.pipe(v.string(), v.isoDate()),
			createdAt: timestamp,
			openedAt: nullableTimestamp,
		}),
	},
	digestItems: {
		table: digestItems,
		columns: getColumns(digestItems),
		row: v.strictObject({
			digestId: integer,
			noteId: integer,
			position: integer,
			action: v.nullable(v.picklist(digestActions)),
			actedAt: nullableTimestamp,
		}),
	},
	settings: {
		table: settings,
		columns: getColumns(settings),
		row: v.strictObject({ key: v.string(), value: v.nonNullable(jsonValue), updatedAt: timestamp }),
	},
	engineRuns: {
		table: engineRuns,
		columns: engineRunColumns,
		excluded: { jobId },
		row: v.strictObject({
			id: integer,
			engine: v.string(),
			model: nullableText,
			task: v.picklist(engineTasks),
			outcome: v.picklist(engineOutcomes),
			startedAt: timestamp,
			durationMs: integer,
			inputTokens: nullableInteger,
			outputTokens: nullableInteger,
			searches: nullableInteger,
			costUsd: v.nullable(finiteNumber),
		}),
	},
}

/** Children first. Internal state is erased too, but never leaves in an export. */
export const eraseTables = [
	telegramUpdates,
	...Object.values(exportedTables)
		.map(({ table }) => table)
		.toReversed(),
	jobs,
	devices,
	browsers,
	sessions,
	owner,
	pushSubscriptions,
	pushKeys,
]

export const searchTable = 'note_search'

export const migrationTable = '__drizzle_migrations'

export const dataFiles = {
	exportsDirectory: 'exports',
	backupsDirectory: 'backups',
	backupName: /^stockpot-\d{4}-\d{2}-\d{2}\.db(?:\.partial)?$/u,
	preMigration: 'stockpot.db.pre-migration',
	wal: 'stockpot.db-wal',
}
