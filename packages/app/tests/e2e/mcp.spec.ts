// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { faker } from '@faker-js/faker'
import { expect, test, type APIRequestContext } from '@playwright/test'
import { briefCardFactory } from '#tests/factories/cards'
import { newNoteFactory } from '#tests/factories/notes'
import { mcpMessage, modernVersion, type McpParams } from '#tests/setup/mcp'
import * as v from 'valibot'

import { ownerServer } from './owner-server'

const { origin, startServer, createOwner } = ownerServer(16)

const createdDevice = v.object({ token: v.string() })

const createdNote = v.object({ id: v.number() })

const reply = v.object({ result: v.looseObject({ resultType: v.literal('complete') }) })

type ModernReply = v.InferOutput<typeof reply>

async function send(
	client: APIRequestContext,
	method: string,
	params?: McpParams,
): Promise<ModernReply> {
	const { headers, body } = mcpMessage(modernVersion, method, params)

	const response = await client.post('/api/mcp', {
		headers: Object.fromEntries(headers),
		data: body,
	})

	expect(response.status()).toBe(200)
	expect(response.headers()).toMatchObject({ 'cache-control': 'no-store' })
	expect(response.headers()).not.toHaveProperty('mcp-session-id')

	return v.parse(reply, await response.json())
}

test.describe('MCP', () => {
	test('uses a device token to write and read back a card over HTTP', async ({
		page,
		playwright,
	}) => {
		const server = await startServer(test.info().config.configFile ?? '')
		const webApp = { headers: { origin } }

		try {
			await createOwner(page, server.code, faker.internet.password({ length: 16 }))

			const created = await page.request.post(`${origin}/api/devices`, {
				...webApp,
				data: { name: 'MCP' },
			})

			expect(created.status()).toBe(201)

			const { token } = v.parse(createdDevice, await created.json())
			const note = newNoteFactory.build({ url: null })
			const captured = await page.request.post(`${origin}/api/notes`, { ...webApp, data: note })

			expect(captured.status()).toBe(201)

			const { id: noteId } = v.parse(createdNote, await captured.json())

			const client = await playwright.request.newContext({
				baseURL: origin,
				extraHTTPHeaders: { authorization: `Bearer ${token}` },
			})

			try {
				expect(await send(client, 'server/discover')).toMatchObject({
					result: {
						resultType: 'complete',
						supportedVersions: expect.arrayContaining([modernVersion]),
					},
				})
				expect(await send(client, 'tools/list')).toMatchObject({
					result: {
						tools: [
							{ name: 'notes_list' },
							{ name: 'note_get' },
							{ name: 'card_save' },
							{ name: 'note_mark' },
							{ name: 'research_queue' },
						],
					},
				})
				expect(
					await send(client, 'tools/call', { name: 'notes_list', arguments: {} }),
				).toMatchObject({
					result: { structuredContent: { notes: [{ id: noteId, text: note.text }] } },
				})

				const card = briefCardFactory.build({ sources: [] })

				expect(
					await send(client, 'tools/call', {
						name: 'card_save',
						arguments: { noteId, depth: 1, card },
					}),
				).toMatchObject({
					result: { structuredContent: { outcome: 'saved', noteId, format: 'brief' } },
				})
				expect(
					await send(client, 'tools/call', { name: 'note_get', arguments: { noteId } }),
				).toMatchObject({
					result: {
						structuredContent: {
							cards: [{ depth: 1, writtenBy: 'mcp', body: { explanation: card.explanation } }],
						},
					},
				})

				const { headers, body } = mcpMessage(modernVersion, 'server/discover')

				headers.set('origin', origin)

				const refused = await client.post('/api/mcp', {
					headers: Object.fromEntries(headers),
					data: body,
				})

				expect(refused.status()).toBe(403)
				expect(refused.headers()).not.toHaveProperty('access-control-allow-origin')
			} finally {
				await client.dispose()
			}
		} finally {
			await server.stop()
		}
	})
})
