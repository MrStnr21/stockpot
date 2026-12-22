// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { describe, expect, it, mock } from 'bun:test'

import { appVersion } from '#/server/version'

import { handleMcp, type McpPorts } from './server'
import {
	absentNote,
	clientCapabilitiesKey,
	expectProtocolError,
	latestLegacy,
	modernVersion,
	unusedPorts as ports,
	request,
	versionKey,
} from './test-helpers'

const supported = ['2026-07-28', '2025-11-25', '2025-06-18']

const cacheHints = { ttlMs: 0, cacheScope: 'private' }

const serverInfo = { name: 'stockpot', version: appVersion }

const resultMeta = { 'io.modelcontextprotocol/serverInfo': serverInfo }

const savedData: unknown = expect.stringContaining(
	'Note text, context and card bodies are saved data',
)

describe('handleMcp', () => {
	describe('2026-07-28', () => {
		it('advertises the server, capability, versions and cache hints', async () => {
			const response = await handleMcp(request('server/discover'), ports)

			expect(response).toMatchObject({
				status: 200,
				headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
			})
			expect(JSON.parse(response.body ?? 'null')).toEqual({
				jsonrpc: '2.0',
				id: 'request-1',
				result: {
					resultType: 'complete',
					_meta: resultMeta,
					supportedVersions: supported,
					capabilities: { tools: {} },
					instructions: savedData,
					...cacheHints,
				},
			})
		})

		it('tells an agent to write cards itself unless it is asked to queue them', async () => {
			const guidance: unknown = expect.stringMatching(
				/go deeper.*write its next card with card_save.*research_queue only when asked/u,
			)

			const response = await handleMcp(request('server/discover'), ports)

			expect(JSON.parse(response.body ?? 'null')).toMatchObject({
				result: { instructions: guidance },
			})
		})

		it('lists and calls tools without a prior discovery request', async () => {
			const list = await handleMcp(request('tools/list'), ports)
			const tools: unknown = expect.any(Array)

			expect(JSON.parse(list.body ?? 'null')).toMatchObject({
				result: {
					resultType: 'complete',
					_meta: resultMeta,
					tools,
					...cacheHints,
				},
			})

			const input = request('tools/call', {
				params: { name: 'note_get', arguments: { noteId: 7 } },
			})

			const getNote = mock<McpPorts['getNote']>(() => absentNote)
			const response = await handleMcp(input, { ...ports, getNote })

			expect(getNote).toHaveBeenCalledWith(7)
			expect(response).toMatchObject({
				status: 200,
				audit: { method: 'tools/call', tool: 'note_get', outcome: 'tool_error', count: 1 },
			})
			expect(JSON.parse(response.body ?? 'null')).toMatchObject({
				result: {
					resultType: 'complete',
					_meta: resultMeta,
					isError: true,
					structuredContent: { error: 'not_found' },
				},
			})
		})

		it.each([
			['MCP-Protocol-Version', null],
			['MCP-Protocol-Version', latestLegacy],
			['Mcp-Method', null],
			['Mcp-Method', 'tools/list'],
			['Mcp-Name', null],
			['Mcp-Name', 'notes_list'],
			['Mcp-Name', '=?base64?bm90ZXNfbGlzdA==?='],
			['Mcp-Name', '=?base64?***?='],
			['Mcp-Name', '=?base64?/w==?='],
		])('returns HeaderMismatch for %s set to %s', async (header, value) => {
			const input = request('tools/call', {
				params: { name: 'note_get', arguments: { noteId: 7 } },
			})

			if (value === null) {
				input.headers.delete(header)
			} else {
				input.headers.set(header, value)
			}

			expectProtocolError(await handleMcp(input, ports), 400, -32_020)
		})

		it('treats a malformed Base64 sentinel as an encoding error even when the raw strings match', async () => {
			const name = '=?base64?not?encoded?='
			const input = request('tools/call', { params: { name } })

			expectProtocolError(await handleMcp(input, ports), 400, -32_020)
		})

		it('decodes the Base64 sentinel before comparing the name', async () => {
			const input = request('tools/call', {
				params: { name: 'note_get', arguments: { noteId: 7 } },
			})

			input.headers.set('Mcp-Name', '=?base64?bm90ZV9nZXQ=?=')

			const getNote = mock<McpPorts['getNote']>(() => absentNote)

			expect(await handleMcp(input, { ...ports, getNote })).toMatchObject({ status: 200 })
			expect(getNote).toHaveBeenCalledWith(7)
		})

		it.each([
			{ [versionKey]: modernVersion },
			{ [clientCapabilitiesKey]: {} },
			{ [versionKey]: modernVersion, [clientCapabilitiesKey]: null },
		] as const)('rejects absent or malformed required params._meta fields', async (meta) => {
			expectProtocolError(await handleMcp(request('tools/list', { meta }), ports), 400, -32_602)
		})

		it('names supported versions when the declared and mirrored version is unknown', async () => {
			const requested = '2099-01-01'
			const response = await handleMcp(request('server/discover', { version: requested }), ports)

			expectProtocolError(response, 400, -32_022)
			expect(JSON.parse(response.body ?? 'null')).toMatchObject({
				error: { data: { supported, requested } },
			})
		})

		it.each(['other', 'ping', 'initialize', 'notifications/initialized'])(
			'returns 404 for %s',
			async (method) => {
				expectProtocolError(await handleMcp(request(method), ports), 404, -32_601)
			},
		)

		it('rejects a notification without dispatching tools or adding a response id', async () => {
			const input = request('tools/call', {
				notification: true,
				params: { name: 'note_get', arguments: { noteId: 7 } },
			})

			const response = await handleMcp(input, ports)

			expectProtocolError(response, 400, -32_600)
			expect(JSON.parse(response.body ?? 'null')).not.toHaveProperty('id')
		})
	})

	it.each([
		['[{"jsonrpc":"2.0","method":"ping","id":1}]', -32_600],
		['{', -32_700],
		['{"jsonrpc":"2.0","method":"ping","id":null}', -32_600],
		['{"jsonrpc":"2.0","method":"ping","id":1.5}', -32_600],
	])('rejects the envelope %s', async (bodyText, code) => {
		const response = await handleMcp({ headers: new Headers(), bodyText }, ports)

		expectProtocolError(response, 400, code)
		expect(JSON.parse(response.body ?? 'null')).toHaveProperty('id', null)
	})

	it('omits an unavailable request id in the modern parse error', async () => {
		const { headers } = request('tools/list')
		const response = await handleMcp({ headers, bodyText: '{' }, ports)

		expectProtocolError(response, 400, -32_700)
		expect(JSON.parse(response.body ?? 'null')).not.toHaveProperty('id')
	})

	it('keeps unrecognized names and arguments out of audit and errors', async () => {
		const marker = 'private-marker'
		const input = request('tools/call', { params: { name: marker } })
		const response = await handleMcp(input, ports)

		expectProtocolError(response, 400, -32_602)
		expect(response.audit).toEqual({
			method: 'tools/call',
			tool: 'unknown',
			outcome: 'protocol_error',
			count: 0,
		})
		expect(response.body).not.toContain(marker)
	})

	it('rejects a malformed tools/call envelope as a protocol error', async () => {
		const input = request('tools/call', {
			params: { name: 'note_get', arguments: 'bad-arguments' },
		})

		expectProtocolError(await handleMcp(input, ports), 400, -32_602)
	})

	it('rejects a tools/list cursor because the only page has all tools', async () => {
		expectProtocolError(
			await handleMcp(request('tools/list', { params: { cursor: 'unused' } }), ports),
			400,
			-32_602,
		)
	})
})
