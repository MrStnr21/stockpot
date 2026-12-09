// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import type { Database } from 'bun:sqlite'
import { afterEach, beforeEach, describe, expect, it, mock, spyOn } from 'bun:test'
import { faker } from '@faker-js/faker'
import { noteRowFactory } from '#tests/factories/notes'
import { sendThroughMiddleware, signedInInstance, type RouteHandler } from '#tests/setup/auth'
import { createTestDb, type TestDb } from '#tests/setup/db'
import { mcpMessage, modernVersion, type McpParams } from '#tests/setup/mcp'

import * as instance from '#/server/db/instance'
import { owner } from '#/server/db/schema/auth'
import { defaultBodyLimit } from '#/server/http'
import { createLogger, log } from '#/server/log'
import { createRequestGate, type RequestGate } from '#/server/owner-data/gate'

import * as mcp from './mcp'

const publicOrigin = 'https://stockpot.example.test'

const url = `${publicOrigin}/api/mcp`

const { GET: getMcp, POST: postMcp, DELETE: deleteMcp } = mcp

function unreadPost(headers: Record<string, string> = {}) {
	const pull = mock((controller: ReadableStreamDefaultController<Uint8Array>) => {
		controller.close()
	})

	const body = new ReadableStream({ pull }, { highWaterMark: 0 })

	const request = new Request(url, {
		method: 'POST',
		body,
		headers: { 'content-type': 'application/json', ...headers },
	})

	return { request, pull }
}

async function expectRefusal(response: Response, status: number, code: number | string) {
	expect([
		response.status,
		response.headers.get('cache-control'),
		await response.json(),
	]).toMatchObject([status, 'no-store', { error: { code } }])
	expect(response.headers.has('access-control-allow-origin')).toBe(false)
}

function expectUnread({ request, pull }: ReturnType<typeof unreadPost>) {
	expect(request.bodyUsed).toBe(false)
	expect(pull).not.toHaveBeenCalled()
	expect(instance.instanceDb).not.toHaveBeenCalled()
}

describe('/api/mcp', () => {
	let sqlite: Database
	let db: TestDb
	let signedIn: ReturnType<typeof signedInInstance>

	beforeEach(async () => {
		;({ db, sqlite } = await createTestDb())
		signedIn = signedInInstance(db, publicOrigin)
		spyOn(instance, 'instanceDb').mockResolvedValue(db)
		spyOn(log, 'info').mockImplementation(() => {
			// Keep audit output out of the test log.
		})
	})

	afterEach(() => {
		mock.restore()
		sqlite.close()
	})

	async function send(
		request: Request,
		{
			session = false,
			gate,
			handler = postMcp,
		}: { session?: boolean; gate?: RequestGate; handler?: RouteHandler } = {},
	) {
		return sendThroughMiddleware(
			{ auth: signedIn.auth, publicOrigin, gate },
			{ request, cookies: session ? signedIn.session : undefined },
			handler,
		)
	}

	it.each(['missing', 'malformed', 'garbage', 'unknown', 'revoked', 'owner reset'] as const)(
		'refuses the credential (%s) before reading the request',
		async (kind) => {
			const { device, token } = signedIn.auth.devices.create('MCP')

			if (kind === 'revoked') {
				expect(signedIn.auth.devices.revoke(device.id)).toBe(true)
			}

			if (kind === 'owner reset') {
				db.delete(owner).run()
			}

			const credentials = {
				missing: {},
				malformed: { authorization: 'Bearer sp1_malformed', origin: publicOrigin },
				garbage: { authorization: 'Bearer garbage' },
				unknown: {
					authorization: `Bearer sp1_${faker.string.alphanumeric(43)}`,
					origin: publicOrigin,
				},
				revoked: { authorization: `Bearer ${token}`, origin: publicOrigin },
				'owner reset': { authorization: `Bearer ${token}` },
			}

			const post = unreadPost(credentials[kind])

			await expectRefusal(await send(post.request, { session: true }), 401, 'unauthorized')
			expectUnread(post)
			expect(log.info).not.toHaveBeenCalled()
		},
	)

	it('refuses a session cookie with a same-origin header before reading the request', async () => {
		const post = unreadPost({ origin: publicOrigin })

		await expectRefusal(await send(post.request, { session: true }), 403, -32_600)
		expectUnread(post)
	})

	it('refuses a session owner even without browser headers', async () => {
		const post = unreadPost()

		const response = await postMcp({
			request: post.request,
			locals: { owner: { id: 1, via: 'session' } },
		})

		await expectRefusal(response, 403, 'device_token_required')
		expectUnread(post)
	})

	it.each([
		['origin', publicOrigin],
		['sec-fetch-site', 'same-origin'],
	])('refuses the %s header from an authenticated device', async (header, value) => {
		const { token } = signedIn.auth.devices.create('MCP')
		const post = unreadPost({ [header]: value, authorization: `Bearer ${token}` })
		const response = await send(post.request)

		expect(response.status).toBe(403)
		expect(response.headers.get('cache-control')).toBe('no-store')
		expect(await response.json()).toEqual({
			jsonrpc: '2.0',
			error: { code: -32_600, message: 'Browser requests are refused.' },
		})
		expectUnread(post)
	})

	it('refuses foreign origins before resolving the owner or reading the request', async () => {
		const { token } = signedIn.auth.devices.create('MCP')

		const post = unreadPost({
			origin: 'https://other.example.test',
			authorization: `Bearer ${token}`,
		})

		const resolveOwner = spyOn(signedIn.auth, 'resolveOwner')
		const handler = mock(postMcp)

		await expectRefusal(await send(post.request, { handler }), 403, 'cross_site')
		expectUnread(post)
		expect(resolveOwner).not.toHaveBeenCalled()
		expect(handler).not.toHaveBeenCalled()
	})

	it.each([
		['GET', getMcp],
		['DELETE', deleteMcp],
	] as const)('says POST is allowed in a public %s response', async (method, handler) => {
		const response = await send(new Request(url, { method }), { handler })

		await expectRefusal(response, 405, 'method_not_allowed')
		expect(response.headers.get('allow')).toBe('POST')
		expect(response.headers.has('mcp-session-id')).toBe(false)
		expect(mcp).not.toHaveProperty('OPTIONS')
		expect(instance.instanceDb).not.toHaveBeenCalled()
	})

	it.each([
		[{ 'content-type': 'text/plain' }, 415, 'unsupported_media_type'],
		[{ 'content-length': String(defaultBodyLimit + 1) }, 413, 'body_too_large'],
	] as const)(
		'rejects the media type or size before reading the body',
		async (headers, status, code) => {
			const { token } = signedIn.auth.devices.create('MCP')
			const post = unreadPost({ ...headers, authorization: `Bearer ${token}` })

			await expectRefusal(await send(post.request), status, code)
			expectUnread(post)
		},
	)

	it('caps the actual stream at 64 KiB without a Content-Length', async () => {
		const { token } = signedIn.auth.devices.create('MCP')

		const body = new ReadableStream<Uint8Array>({
			start(controller) {
				controller.enqueue(new Uint8Array(defaultBodyLimit))
				controller.enqueue(new Uint8Array(1))
				controller.close()
			},
		})

		const request = new Request(url, {
			method: 'POST',
			body,
			headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
		})

		await expectRefusal(await send(request), 413, 'body_too_large')
		expect(request.headers.has('content-length')).toBe(false)
		expect(instance.instanceDb).not.toHaveBeenCalled()
	})

	it('answers 503 while erasing before resolving the owner or reading the request', async () => {
		const { token } = signedIn.auth.devices.create('MCP')
		const post = unreadPost({ authorization: `Bearer ${token}` })
		const gate = createRequestGate()
		const resolveOwner = spyOn(signedIn.auth, 'resolveOwner')
		const handler = mock(postMcp)

		expect(await gate.close({ keep: 0, timeoutMs: 10 })).toBe(true)
		const response = await send(post.request, { gate, handler })

		await expectRefusal(response, 503, 'erasing')
		expect(response.headers.get('retry-after')).toBe('5')
		expectUnread(post)
		expect(resolveOwner).not.toHaveBeenCalled()
		expect(handler).not.toHaveBeenCalled()
	})

	it('logs exactly one line of safe audit fields per JSON-RPC request', async () => {
		const { token } = signedIn.auth.devices.create('MCP')
		const note = await noteRowFactory.transient({ db }).create()
		const argument = 'value-sent-in-a-tool-argument'
		const header = 'value-sent-in-a-client-header'
		const messages: string[] = []

		const logger = createLogger((_level, line) => {
			messages.push(line)
		})

		const audit = spyOn(log, 'info').mockImplementation(logger.info)

		async function call(method: string, params?: McpParams) {
			const message = mcpMessage(modernVersion, method, params)

			message.headers.set('authorization', `Bearer ${token}`)
			message.headers.set('x-client-name', header)

			return send(new Request(url, { ...message, method: 'POST' }))
		}

		const listed = await call('tools/call', { name: 'notes_list', arguments: {} })
		const invalid = await call('tools/call', { name: 'notes_list', arguments: { day: argument } })
		const unknown = await call(argument)

		expect([listed.status, invalid.status, unknown.status]).toEqual([200, 200, 404])
		expect(await listed.text()).toContain(note.text)

		const calls = audit.mock.calls.map(([message, fields]) => {
			const { ms, ...rest } = fields ?? {}

			expect(message).toBe('MCP call')
			expect(ms).toBeNumber()

			return rest
		})

		expect(calls).toEqual([
			{ method: 'tools/call', tool: 'notes_list', outcome: 'ok', count: 1 },
			{ method: 'tools/call', tool: 'notes_list', outcome: 'tool_error', count: 0 },
			{ method: 'unknown', outcome: 'protocol_error', count: 0 },
		])
		expect(messages).toHaveLength(3)
		const logged = messages.join('\n')

		for (const value of [note.text, argument, header, 'x-client-name', 'authorization', 'sp1_']) {
			expect(logged).not.toContain(value)
		}
	})
})
