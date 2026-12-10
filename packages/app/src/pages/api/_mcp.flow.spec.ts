// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import type { Database } from 'bun:sqlite'
import { afterEach, beforeEach, describe, expect, it, mock, setSystemTime, spyOn } from 'bun:test'
import { briefCardFactory, sourceFactory } from '#tests/factories/cards'
import { categoryRowFactory } from '#tests/factories/categories'
import { noteRowFactory } from '#tests/factories/notes'
import { sendThroughMiddleware, signedInInstance, type SignedInInstance } from '#tests/setup/auth'
import { createTestDb, type TestDb } from '#tests/setup/db'
import {
	legacyVersion,
	mcpMessage,
	modernVersion,
	type McpParams,
	type McpVersion,
} from '#tests/setup/mcp'
import * as v from 'valibot'

import * as notesFeature from '#/features/notes/server'
import { updateSettings } from '#/features/settings/server'
import * as instance from '#/server/db/instance'
import type { JsonValue } from '#/server/engines/contract'
import * as links from '#/server/links/open-link'
import { log } from '#/server/log'

import { POST } from './mcp'

const publicOrigin = 'https://stockpot.example.test'

const toolResult = v.object({
	structuredContent: v.unknown(),
	isError: v.optional(v.boolean(), false),
})

const toolReply = v.object({ result: toolResult })

describe('MCP note-to-card flow', () => {
	let db: TestDb
	let sqlite: Database
	let auth: SignedInInstance['auth']
	let token: string

	beforeEach(async () => {
		setSystemTime(new Date('2026-11-27T12:00:00Z'))
		;({ db, sqlite } = await createTestDb())
		;({ auth } = signedInInstance(db, publicOrigin))
		;({ token } = auth.devices.create('MCP'))
		spyOn(instance, 'instanceDb').mockResolvedValue(db)
		spyOn(links, 'openLink').mockResolvedValue({ kind: 'open', status: 200 })
		spyOn(log, 'info').mockImplementation(() => {
			// Keep audit output out of the test log.
		})
		updateSettings(db, { digest: { timeZone: 'UTC' } })
	})

	afterEach(() => {
		mock.restore()
		setSystemTime()
		sqlite.close()
	})

	async function send(version: McpVersion, method: string, params?: McpParams) {
		const message = mcpMessage(version, method, params)

		message.headers.set('authorization', `Bearer ${token}`)
		message.headers.set('mcp-session-id', 'ignored-session')
		message.headers.set('last-event-id', 'ignored-event')

		const request = new Request(`${publicOrigin}/api/mcp`, { ...message, method: 'POST' })

		const response = await sendThroughMiddleware({ auth, publicOrigin }, { request }, POST)

		expect(response.headers.get('cache-control')).toBe('no-store')
		expect(response.headers.has('mcp-session-id')).toBe(false)
		expect(response.headers.has('access-control-allow-origin')).toBe(false)

		return response
	}

	async function connect(version: McpVersion) {
		if (version === legacyVersion) {
			const initialized = await send(version, 'initialize', {
				protocolVersion: version,
				capabilities: {},
				clientInfo: { name: 'test-client', version: '1' },
			})

			expect([initialized.status, await initialized.json()]).toMatchObject([
				200,
				{ result: { protocolVersion: version, serverInfo: { name: 'stockpot' } } },
			])

			const notification = await send(version, 'notifications/initialized')

			expect([notification.status, await notification.text()]).toEqual([202, ''])

			return
		}

		const discovered = await send(version, 'server/discover')

		expect([discovered.status, await discovered.json()]).toMatchObject([
			200,
			{
				result: {
					resultType: 'complete',
					supportedVersions: [version, legacyVersion, '2025-06-18'],
				},
			},
		])
	}

	async function call(
		version: McpVersion,
		name: string,
		args: Readonly<Record<string, JsonValue>>,
	) {
		const response = await send(version, 'tools/call', { name, arguments: args })

		expect(response.status).toBe(200)

		return v.parse(toolReply, await response.json()).result
	}

	it.each([legacyVersion, modernVersion] as const)(
		'reads, saves and marks yesterday’s note over %s',
		async (version) => {
			const changeNote = spyOn(notesFeature, 'changeNote')
			const openLink = spyOn(links, 'openLink')
			const category = await categoryRowFactory.transient({ db }).create({ format: 'brief' })
			const notes = noteRowFactory.transient({ db }).params({ categoryId: category.id })
			const yesterday = await notes.create({ createdAt: new Date('2026-11-26T18:00:00Z') })

			await notes.create({ createdAt: new Date('2026-11-27T10:00:00Z') })
			await connect(version)

			const tools = await send(version, 'tools/list')

			expect([tools.status, await tools.json()]).toMatchObject([
				200,
				{
					result: {
						tools: [
							{ name: 'notes_list' },
							{ name: 'note_get' },
							{ name: 'card_save' },
							{ name: 'note_mark' },
							{ name: 'research_queue' },
						],
					},
				},
			])

			const { id: noteId } = yesterday
			const listed = await call(version, 'notes_list', { day: 'yesterday' })

			expect(listed).toMatchObject({
				isError: false,
				structuredContent: {
					timeZone: 'UTC',
					notes: [{ id: noteId, text: yesterday.text }],
					nextCursor: null,
				},
			})
			expect(await call(version, 'note_get', { noteId })).toMatchObject({
				isError: false,
				structuredContent: {
					note: { id: noteId },
					cards: [],
					next: { depth: 1, format: 'brief', schema: { type: 'object' } },
				},
			})

			const source = sourceFactory.build()
			const card = briefCardFactory.build({ sources: [source] })

			expect(await call(version, 'card_save', { noteId, depth: 1, card })).toMatchObject({
				isError: false,
				structuredContent: {
					outcome: 'saved',
					noteId,
					depth: 1,
					sources: { kept: 1, dropped: 0 },
				},
			})
			expect(openLink.mock.calls.map(([url]) => url)).toEqual([source.url])
			expect(openLink.mock.calls[0]?.[1]?.signal).toBeInstanceOf(AbortSignal)
			expect(await call(version, 'note_get', { noteId })).toMatchObject({
				isError: false,
				structuredContent: {
					note: { id: noteId, status: 'ready' },
					cards: [
						{
							depth: 1,
							writtenBy: 'mcp',
							sources: [source],
							body: { explanation: card.explanation },
						},
					],
				},
			})
			expect(await call(version, 'note_mark', { noteId, mark: 'read' })).toEqual({
				isError: false,
				structuredContent: { noteId, outcome: 'changed', status: 'read', kept: false },
			})
			expect(await call(version, 'note_mark', { noteId, mark: 'read' })).toEqual({
				isError: false,
				structuredContent: { noteId, outcome: 'unchanged', status: 'read', kept: false },
			})
			expect(changeNote).toHaveBeenCalledTimes(1)
		},
	)

	it('returns safe errors for a conflicting status and a deleted note', async () => {
		const notes = noteRowFactory.transient({ db })
		const fresh = await notes.create({ status: 'new' })
		const deleted = await notes.create({ deletedAt: new Date() })

		expect(await call(modernVersion, 'note_mark', { noteId: fresh.id, mark: 'read' })).toEqual({
			isError: true,
			structuredContent: { error: 'status_conflict', from: 'new', to: 'read' },
		})
		expect(await call(modernVersion, 'note_mark', { noteId: deleted.id, mark: 'read' })).toEqual({
			isError: true,
			structuredContent: { error: 'not_found' },
		})
	})

	it('continues after the last note when the serialized page reaches its byte budget', async () => {
		const created = await noteRowFactory.transient({ db }).createList(50, {
			createdAt: new Date('2026-11-27T10:00:00Z'),
			text: 'я'.repeat(1000),
			url: `https://example.test/${'a'.repeat(600)}`,
		})

		const listedNote = v.object({ id: v.number() })

		const pageSchema = v.object({
			notes: v.array(listedNote),
			nextCursor: v.nullable(v.string()),
		})

		const first = await call(modernVersion, 'notes_list', { limit: 50 })
		const firstPage = v.parse(pageSchema, first.structuredContent)
		const cursor = v.parse(v.string(), firstPage.nextCursor)
		const second = await call(modernVersion, 'notes_list', { limit: 50, cursor })
		const secondPage = v.parse(pageSchema, second.structuredContent)

		expect(first.isError).toBe(false)
		expect(firstPage.notes.length).toBeGreaterThan(0)
		expect(firstPage.notes.length).toBeLessThan(50)
		expect(second.isError).toBe(false)
		expect(secondPage.nextCursor).toBeNull()
		expect([...firstPage.notes, ...secondPage.notes].map(({ id }) => id)).toEqual(
			created.map(({ id }) => id).toReversed(),
		)
	})

	it('includes a single note even when it exceeds the notes budget', async () => {
		const text = 'я'.repeat(50 * 1024)
		const { id } = await noteRowFactory.transient({ db }).create({ text })
		const listed = await call(modernVersion, 'notes_list', { limit: 50 })

		expect(listed).toMatchObject({
			isError: false,
			structuredContent: { notes: [{ id, text }], nextCursor: null },
		})
	})
})
