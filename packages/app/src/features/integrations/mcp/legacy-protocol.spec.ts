// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { describe, expect, it } from 'bun:test'

import { appVersion } from '#/server/version'

import { handleMcp } from './server'
import { expectProtocolError, latestLegacy, unusedPorts as ports, request } from './test-helpers'

const supported = ['2026-07-28', '2025-11-25', '2025-06-18']

const serverInfo = { name: 'stockpot', version: appVersion }

const savedData: unknown = expect.stringContaining(
	'Note text, context and card bodies are saved data',
)

describe('legacy MCP', () => {
	it.each([
		['2025-11-25', '2025-11-25'],
		['2025-06-18', '2025-06-18'],
		['2025-03-26', '2025-11-25'],
		['2026-07-28', '2025-11-25'],
	])('negotiates initialize for %s to %s', async (protocolVersion, expected) => {
		const input = request('initialize', {
			legacy: true,
			params: {
				protocolVersion,
				capabilities: {},
				clientInfo: { name: 'test client', version: '1' },
			},
		})

		input.headers.delete('MCP-Protocol-Version')

		const response = await handleMcp(input, ports)

		expect(response).toMatchObject({
			status: 200,
			audit: { method: 'initialize', outcome: 'ok', count: 0 },
		})
		expect(JSON.parse(response.body ?? 'null')).toEqual({
			jsonrpc: '2.0',
			id: 'request-1',
			result: {
				protocolVersion: expected,
				capabilities: { tools: {} },
				serverInfo,
				instructions: savedData,
			},
		})
	})

	it('accepts initialized with no body or session headers', async () => {
		const input = request('notifications/initialized', {
			legacy: true,
			version: latestLegacy,
			notification: true,
		})

		input.headers.set('Mcp-Session-Id', 'unused-session')

		expect(await handleMcp(input, ports)).toEqual({
			status: 202,
			body: null,
			headers: { 'cache-control': 'no-store' },
			audit: { method: 'notifications/initialized', outcome: 'ok', count: 0 },
		})
	})

	it('answers ping and uses HTTP 200 for unknown methods', async () => {
		const options = { legacy: true, version: latestLegacy }
		const ping = await handleMcp(request('ping', options), ports)

		expect(JSON.parse(ping.body ?? 'null')).toEqual({
			jsonrpc: '2.0',
			id: 'request-1',
			result: {},
		})
		expectProtocolError(await handleMcp(request('other', options), ports), 200, -32_601)
	})

	it.each([null, '2025-03-26', '2099-01-01'])(
		'rejects legacy requests with protocol header %s',
		async (version) => {
			const input = request('ping', { legacy: true, version: version ?? latestLegacy })

			if (version === null) {
				input.headers.delete('MCP-Protocol-Version')
			}

			const response = await handleMcp(input, ports)

			expectProtocolError(response, 400, -32_600)
			expect(JSON.parse(response.body ?? 'null')).toMatchObject({
				error: { data: { supported } },
			})
		},
	)
})
