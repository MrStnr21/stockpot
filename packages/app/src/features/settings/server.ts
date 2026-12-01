// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

/*
 * Runtime settings the owner changes in the app, one JSON value per section in the `settings` table.
 * A stored section is read as a patch over the defaults, so a missing row, or a field added after the
 * row was written, reads as its default. The engine sections are defined in src/server/engines/.
 *
 * Engine keys never leave the server: everything sent to a client goes through `toPublicSettings`,
 * which shows each one, and the agent command from the environment, only as "set" or "not set".
 * Keys are stored as plain text.
 * The nightly batch uses them unattended, so an encryption key would have to live on the same machine
 * as the database, and whoever can read the data directory could read both; the directory's
 * permissions and the owner's backups protect them instead (decided 2026-11-19).
 */
import { and, eq, isNotNull, sql } from 'drizzle-orm'
import * as v from 'valibot'

import { config } from '#/server/config'
import type { Db } from '#/server/db/client'
import { settings as settingsTable } from '#/server/db/schema/settings'
import {
	applyEnginesPatch,
	defaultEngines,
	defaultRouting,
	enginesPatchSchema,
	enginesSchema,
	routingPatchSchema,
	routingSchema,
	toPublicEngines,
} from '#/server/engines/settings'
import { log } from '#/server/log'

import type { PublicSettings } from './shared/types'

/** The runtime's spelling of a zone, such as `Europe/Berlin` for `europe/berlin`; throws on an unknown one. */
function canonicalTimeZone(value: string) {
	return new Intl.DateTimeFormat('en-US', { timeZone: value }).resolvedOptions().timeZone
}

/*
 * A named zone from the IANA database that both Intl and Temporal accept, so the job runner (SRV-6)
 * can schedule in it. That includes fixed-offset names such as EST, GMT and Etc/GMT+5, which are IANA
 * entries too. Offset strings such as +05:00 are refused: Intl and Temporal take them, but they are
 * not names. `Intl.supportedValuesOf('timeZone')` is not the test: Bun 1.4's list lacks current names
 * such as Europe/Kyiv and Asia/Kolkata, which both APIs accept (checked 2026-11-19).
 */
function isTimeZone(value: string) {
	if (/^[+-]/u.test(value)) {
		return false
	}

	try {
		return Temporal.Now.zonedDateTimeISO(canonicalTimeZone(value)).timeZoneId !== ''
	} catch {
		return false
	}
}

/** The server's own zone, or UTC when the runtime reports one that is not a named IANA zone. */
function serverTimeZone() {
	const zone = new Intl.DateTimeFormat().resolvedOptions().timeZone

	return isTimeZone(zone) ? canonicalTimeZone(zone) : 'UTC'
}

const clockTime = v.pipe(
	v.string(),
	v.regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/u, 'Use a 24-hour time, such as 08:30'),
)

const digestLimit = v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(50))

const timeZone = v.pipe(
	v.string(),
	v.check(isTimeZone, 'Use an IANA time zone, such as Europe/Berlin'),
	v.transform(canonicalTimeZone),
)

export const languageCode = v.pipe(
	v.string(),
	v.regex(/^[a-z]{2}$/u, 'Use a two-letter ISO 639-1 code, such as en'),
)

export const digestSchema = v.object({
	/** When the morning digest arrives, as HH:MM in `timeZone`. */
	time: clockTime,
	/** When the nightly batch starts, as HH:MM in `timeZone`. */
	batchTime: clockTime,
	/** How many cards one digest holds at most. */
	limit: digestLimit,
	/** The IANA time zone the daily schedules fire in. */
	timeZone,
})

const settingsSchema = v.object({
	digest: digestSchema,
	cardLanguage: languageCode,
	engines: enginesSchema,
	routing: routingSchema,
})

export type Settings = v.InferOutput<typeof settingsSchema>

/**
 * A change to settings, and the shape a stored section is read in. A field left out keeps its value;
 * `null` clears a key or a model. `routing.categories` and `routing.fallbackOrder` are replaced whole.
 */
export const settingsPatchSchema = v.partial(
	v.object({
		digest: v.partial(digestSchema),
		cardLanguage: languageCode,
		engines: enginesPatchSchema,
		routing: routingPatchSchema,
	}),
)

export type SettingsPatch = v.InferOutput<typeof settingsPatchSchema>

type SectionKey = keyof Settings

const sectionKeys: readonly SectionKey[] = ['digest', 'cardLanguage', 'engines', 'routing']

/** The settings of a new instance. The time zone defaults to the server's own, or UTC. */
export function defaultSettings(): Settings {
	return {
		digest: {
			time: '08:30',
			batchTime: '06:30',
			limit: 5,
			timeZone: serverTimeZone(),
		},
		cardLanguage: 'en',
		engines: defaultEngines(),
		routing: defaultRouting(),
	}
}

function applyPatch(settings: Settings, patch: SettingsPatch): Settings {
	return {
		digest: { ...settings.digest, ...patch.digest },
		cardLanguage: patch.cardLanguage ?? settings.cardLanguage,
		engines: applyEnginesPatch(settings.engines, patch.engines ?? {}),
		routing: { ...settings.routing, ...patch.routing },
	}
}

function issuePath(issue: v.BaseIssue<unknown>) {
	return v.getDotPath(issue) ?? 'settings'
}

/** The database or a transaction on it: both run the same synchronous queries. */
type Queries = Db | Parameters<Parameters<Db['transaction']>[0]>[0]

interface StoredSettings {
	/** Every stored section that validates, as a patch over the defaults. */
	readonly sections: SettingsPatch
	readonly issues: readonly v.BaseIssue<unknown>[]
}

/** Parses each stored section on its own, so one invalid section leaves the others readable. */
function readStored(db: Queries): StoredSettings {
	return db
		.select()
		.from(settingsTable)
		.all()
		.reduce<StoredSettings>(
			({ sections, issues }, row) => {
				const result = v.safeParse(settingsPatchSchema, { [row.key]: row.value })

				return result.success
					? { sections: { ...sections, ...result.output }, issues }
					: { sections, issues: [...issues, ...result.issues] }
			},
			{ sections: {}, issues: [] },
		)
}

/** Reads every section, falling back to the defaults; a stored value that no longer validates throws. */
export function readSettings(db: Queries): Settings {
	const { sections, issues } = readStored(db)

	if (issues.length > 0) {
		const details = issues.map((issue) => `${issuePath(issue)}: ${issue.message}`)

		throw new Error(`Stored settings are invalid: ${details.join('; ')}`)
	}

	return applyPatch(defaultSettings(), sections)
}

/**
 * Applies a patch built from the current settings and stores the sections it touches. Reading,
 * merging and writing share one synchronous transaction, so two changes to the same section cannot
 * drop each other's fields, even to part of a section that is replaced whole. A stored section that
 * no longer validates counts as its defaults here, so a patch can repair it; a section the patch
 * leaves out is not written.
 */
export function updateSettingsWith(db: Db, build: (current: Settings) => SettingsPatch): Settings {
	return db.transaction((tx) => {
		const current = applyPatch(defaultSettings(), readStored(tx).sections)
		const patch = build(current)
		const next = applyPatch(current, patch)

		const rows = sectionKeys.flatMap((key) =>
			patch[key] === undefined ? [] : [{ key, value: next[key] }],
		)

		if (rows.length > 0) {
			tx.insert(settingsTable)
				.values(rows)
				.onConflictDoUpdate({
					target: settingsTable.key,
					set: { value: sql`excluded.value`, updatedAt: new Date() },
				})
				.run()
		}

		return next
	})
}

/** Applies a validated patch, as `updateSettingsWith` does. */
export function updateSettings(db: Db, patch: SettingsPatch): Settings {
	return updateSettingsWith(db, () => patch)
}

/** SQLite may reuse a deleted category's id, so clear its override in the deletion transaction. */
export function removeCategoryRouting(tx: Queries, categoryId: number): void {
	const path = `$.categories."${categoryId}"`
	const { key, value } = settingsTable

	tx.update(settingsTable)
		.set({ value: sql`json_remove(${value}, ${path})` })
		.where(and(eq(key, 'routing'), isNotNull(sql`json_type(${value}, ${path})`)))
		.run()
}

/**
 * Digest settings fall back to defaults for invalid sections so the server can start and the
 * owner can repair them.
 */
function readDigestSetting<K extends keyof Settings['digest']>(
	db: Db,
	key: K,
): Settings['digest'][K] {
	const { sections, issues } = readStored(db)

	if (issues.length > 0) {
		log.warn('Invalid stored settings', { paths: issues.map((issue) => issuePath(issue)) })
	}

	const digest: Partial<Settings['digest']> | undefined = sections.digest

	return digest?.[key] ?? defaultSettings().digest[key]
}

export function readTimeZone(db: Db): string {
	return readDigestSetting(db, 'timeZone')
}

export function readBatchTime(db: Db): string {
	return readDigestSetting(db, 'batchTime')
}

export function readDigestTime(db: Db): string {
	return readDigestSetting(db, 'time')
}

export function readDigestLimit(db: Db): number {
	return readDigestSetting(db, 'limit')
}

/** The one serializer for settings sent to a client. */
export function toPublicSettings(
	{ digest, cardLanguage, engines, routing }: Settings,
	agentCommand = config.agentCommand,
): PublicSettings {
	return { digest, cardLanguage, engines: toPublicEngines(engines, agentCommand), routing }
}
