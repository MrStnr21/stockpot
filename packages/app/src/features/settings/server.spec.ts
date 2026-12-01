// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { afterEach, beforeEach, describe, expect, it, spyOn } from 'bun:test'
import { agentCommand, configuredSettingsFactory } from '#tests/factories/settings'
import { createTestDb, type TestDb } from '#tests/setup/db'
import * as v from 'valibot'

import { settings as settingsTable } from '#/server/db/schema/settings'
import { log } from '#/server/log'

import {
	defaultSettings,
	readBatchTime,
	readDigestLimit,
	readDigestTime,
	readSettings,
	readTimeZone,
	settingsPatchSchema,
	toPublicSettings,
	updateSettings,
	type Settings,
} from './server'

/** Every key in the settings, the values no client may ever receive. */
function secretsOf({ engines }: Settings) {
	return [engines.gemini.apiKey, engines['openai-compatible'].apiKey].filter(
		(secret) => secret !== null,
	)
}

function parseZone(timeZone: string) {
	return v.safeParse(settingsPatchSchema, { digest: { timeZone } })
}

describe('settings', () => {
	let db: TestDb

	beforeEach(async () => {
		;({ db } = await createTestDb())
	})

	describe('on a new instance', () => {
		it('reads the defaults', () => {
			expect(readSettings(db)).toEqual(defaultSettings())
			expect(readBatchTime(db)).toBe('06:30')
			expect([readDigestTime(db), readDigestLimit(db)]).toEqual(['08:30', 5])
			expect(readTimeZone(db)).toBe(new Intl.DateTimeFormat().resolvedOptions().timeZone)
		})

		it('ships no engine configured', () => {
			expect(secretsOf(defaultSettings())).toEqual([])
		})
	})

	describe('updateSettings', () => {
		it('reads back what it stored', () => {
			const configured = configuredSettingsFactory.build()

			const returned = updateSettings(db, configured)

			expect(returned).toEqual(configured)
			expect(readSettings(db)).toEqual(configured)
		})

		it('keeps what a patch leaves out', () => {
			const configured = configuredSettingsFactory.build()

			updateSettings(db, configured)
			updateSettings(db, {
				digest: { limit: 3 },
				engines: { gemini: { models: { fast: 'faster' } } },
			})

			expect(readSettings(db)).toEqual({
				...configured,
				digest: { ...configured.digest, limit: 3 },
				engines: {
					...configured.engines,
					gemini: {
						...configured.engines.gemini,
						models: { ...configured.engines.gemini.models, fast: 'faster' },
					},
				},
			})
		})

		it('keeps both of two concurrent patches to one section', async () => {
			await Promise.all([
				Promise.resolve().then(() =>
					updateSettings(db, { engines: { gemini: { apiKey: 'gemini-key' } } }),
				),
				Promise.resolve().then(() =>
					updateSettings(db, {
						engines: { 'openai-compatible': { baseUrl: 'http://localhost:11434/v1' } },
					}),
				),
			])

			expect(readSettings(db).engines).toMatchObject({
				gemini: { apiKey: 'gemini-key' },
				'openai-compatible': { baseUrl: 'http://localhost:11434/v1' },
			})
		})

		it('clears a key set to null', () => {
			updateSettings(db, configuredSettingsFactory.build())
			updateSettings(db, { engines: { gemini: { apiKey: null } } })

			const { engines } = readSettings(db)

			expect(engines.gemini.apiKey).toBeNull()
		})

		it('feeds the digest setting getters', () => {
			updateSettings(db, { digest: { timeZone: 'America/New_York', time: '07:15', limit: 9 } })

			expect(readTimeZone(db)).toBe('America/New_York')
			expect([readDigestTime(db), readDigestLimit(db)]).toEqual(['07:15', 9])
		})
	})

	describe('the nightly batch time', () => {
		it('defaults the batch time in an older stored digest', () => {
			const { time, timeZone } = configuredSettingsFactory.build().digest
			db.insert(settingsTable).values({ key: 'digest', value: { time, timeZone } }).run()

			expect(readSettings(db).digest).toMatchObject({ time, timeZone, batchTime: '06:30' })
			expect(readBatchTime(db)).toBe('06:30')
		})

		it('reads a patched batch time without changing the digest time', () => {
			const { digest } = updateSettings(db, configuredSettingsFactory.build())
			const patch = v.parse(settingsPatchSchema, { digest: { batchTime: '23:59' } })

			updateSettings(db, patch)

			expect(readSettings(db).digest).toEqual({ ...digest, batchTime: '23:59' })
			expect(readBatchTime(db)).toBe('23:59')
		})
	})

	describe('with a stored value that no longer validates', () => {
		beforeEach(async () => {
			await db.insert(settingsTable).values({ key: 'digest', value: { limit: 0 } })
		})

		it('refuses to read it', () => {
			expect(() => readSettings(db)).toThrow('Stored settings are invalid: digest.limit')
		})

		it('lets a patch replace it', () => {
			updateSettings(db, { digest: { limit: 3 } })

			expect(readSettings(db).digest).toEqual({ ...defaultSettings().digest, limit: 3 })
		})

		it('keeps the other sections apart from it', () => {
			updateSettings(db, { cardLanguage: 'fr' })
			updateSettings(db, { digest: { time: '06:00' } })

			expect(readSettings(db)).toMatchObject({ cardLanguage: 'fr', digest: { time: '06:00' } })
		})
	})

	describe('the time zone', () => {
		it.each([
			'Europe/Berlin',
			'America/New_York',
			'UTC',
			'Europe/Kyiv',
			'Asia/Kolkata',
			'EST',
			'Etc/GMT+5',
		])('accepts %s', (zone) => {
			expect(parseZone(zone).output).toEqual({ digest: { timeZone: zone } })
		})

		it('takes the runtime spelling of a zone', () => {
			expect(parseZone('europe/berlin').output).toEqual({ digest: { timeZone: 'Europe/Berlin' } })
		})

		it.each(['Mars/Olympus', '+05:00', '-03:30', 'Europe/', 'local'])('rejects %s', (zone) => {
			const result = parseZone(zone)

			expect(result.issues?.map((issue) => [v.getDotPath(issue), issue.message])).toEqual([
				['digest.timeZone', 'Use an IANA time zone, such as Europe/Berlin'],
			])
		})
	})

	describe('schedule settings when a stored section is invalid', () => {
		let warn: ReturnType<typeof spyOn<typeof log, 'warn'>>

		beforeEach(() => {
			warn = spyOn(log, 'warn').mockImplementation(() => {
				// The warning is asserted in place of writing to stderr.
			})
		})

		afterEach(() => {
			warn.mockRestore()
		})

		it.each([
			[{ timeZone: '+05:00' }, 'digest.timeZone'],
			[{ timeZone: 'UTC', batchTime: '05:45', time: '07:15', limit: 0 }, 'digest.limit'],
			[{ batchTime: '24:00' }, 'digest.batchTime'],
		] as const)('defaults the digest and warns about %j', (value, path) => {
			db.insert(settingsTable).values({ key: 'digest', value }).run()

			expect(readTimeZone(db)).toBe(defaultSettings().digest.timeZone)
			expect(readBatchTime(db)).toBe('06:30')
			expect([readDigestTime(db), readDigestLimit(db)]).toEqual(['08:30', 5])
			const warning: Parameters<typeof log.warn> = ['Invalid stored settings', { paths: [path] }]
			expect(warn.mock.calls).toEqual([warning, warning, warning, warning])
		})

		it('keeps the stored zone when another section is invalid', () => {
			updateSettings(db, { digest: { timeZone: 'Europe/Berlin' } })
			db.insert(settingsTable).values({ key: 'cardLanguage', value: 'English' }).run()

			expect(readTimeZone(db)).toBe('Europe/Berlin')
			expect(warn.mock.calls).toEqual([['Invalid stored settings', { paths: ['cardLanguage'] }]])
		})
	})

	describe('settingsPatchSchema', () => {
		it.each([
			['a time past midnight', { digest: { time: '24:00' } }],
			['a batch time without a leading zero', { digest: { batchTime: '6:30' } }],
			['an empty digest', { digest: { limit: 0 } }],
			['an unknown time zone', { digest: { timeZone: 'Mars/Olympus' } }],
			['a language name', { cardLanguage: 'English' }],
			['an unknown engine', { routing: { fallbackOrder: ['gemini', 'llama'] } }],
			['an engine twice', { routing: { fallbackOrder: ['gemini', 'gemini'] } }],
			['an unknown tier', { routing: { categories: { '1': { engine: 'gemini', tier: 'max' } } } }],
			[
				'a base URL that is not http',
				{ engines: { 'openai-compatible': { baseUrl: 'file:///' } } },
			],
			['an empty key', { engines: { gemini: { apiKey: '  ' } } }],
		])('rejects %s', (_name, patch) => {
			expect(v.safeParse(settingsPatchSchema, patch).success).toBe(false)
		})
	})

	describe('toPublicSettings', () => {
		let configured: Settings
		let command: string

		beforeEach(() => {
			updateSettings(db, configuredSettingsFactory.build())
			configured = readSettings(db)
			command = agentCommand()
		})

		it('contains no key and not the agent command, at any depth', () => {
			const serialized = JSON.stringify(toPublicSettings(configured, command))
			const secrets = [...secretsOf(configured), command]

			expect(secrets).toHaveLength(3)

			for (const secret of secrets) {
				expect(serialized).not.toContain(secret)
			}
		})

		it('shows each key and the agent command as set', () => {
			expect(toPublicSettings(configured, command).engines).toMatchObject({
				'agent-command': { command: 'set' },
				gemini: { apiKey: 'set' },
				'openai-compatible': { apiKey: 'set' },
			})
		})

		it('shows a missing key and a missing agent command as not set', () => {
			expect(toPublicSettings(defaultSettings(), null).engines).toMatchObject({
				'agent-command': { command: 'not set' },
				gemini: { apiKey: 'not set' },
				'openai-compatible': { apiKey: 'not set' },
			})
		})

		it('keeps everything that is not a key', () => {
			const { engines, ...rest } = toPublicSettings(configured, command)

			expect(rest).toEqual({
				digest: configured.digest,
				cardLanguage: configured.cardLanguage,
				routing: configured.routing,
			})
			expect(engines['openai-compatible']).toMatchObject({
				baseUrl: configured.engines['openai-compatible'].baseUrl,
				models: configured.engines['openai-compatible'].models,
			})
		})
	})
})
