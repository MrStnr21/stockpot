// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { expect } from 'bun:test'
import * as v from 'valibot'

import type { JsonValue } from '#/server/engines/contract'

import { handleMcp, type McpPorts, type McpReply } from './server'
import type { ToolPayload } from './tool'

function unexpectedPort(): never {
	throw new Error('Unexpected port call.')
}

export const absentNote: ReturnType<McpPorts['getNote']> = undefined

export const unusedPorts: McpPorts = {
	listNotes: unexpectedPort,
	noteCursor: unexpectedPort,
	getNote: unexpectedPort,
	readCards: unexpectedPort,
	nextCard: unexpectedPort,
	saveCard: unexpectedPort,
	markNote: unexpectedPort,
	researchFirst: unexpectedPort,
	researchNext: unexpectedPort,
	timeZone: unexpectedPort,
	now: unexpectedPort,
}

export const versionKey = 'io.modelcontextprotocol/protocolVersion'

export const clientCapabilitiesKey = 'io.modelcontextprotocol/clientCapabilities'

export const modernVersion = '2026-07-28'

export const latestLegacy = '2025-11-25'

interface Params {
	readonly name?: string
	readonly arguments?: { readonly noteId: number } | string
	readonly cursor?: string
	readonly protocolVersion?: string
	readonly capabilities?: Record<string, never>
	readonly clientInfo?: { name: string; version: string }
}

interface RequestOptions {
	readonly version?: string
	readonly legacy?: boolean
	readonly notification?: boolean
	readonly params?: Params
	readonly meta?: { [versionKey]?: string; [clientCapabilitiesKey]?: Record<string, never> | null }
}

export function request(
	method: string,
	{
		version = modernVersion,
		legacy = false,
		notification = false,
		params,
		meta,
	}: RequestOptions = {},
): Parameters<typeof handleMcp>[0] {
	const headers = new Headers({
		'mcp-protocol-version': version,
		accept: 'application/json, text/event-stream',
	})

	const id = notification ? undefined : 'request-1'

	if (!legacy) {
		headers.set('mcp-method', method)

		if (params?.name !== undefined) {
			headers.set('mcp-name', params.name)
		}
	}

	const bodyParams = legacy
		? params
		: { ...params, _meta: meta ?? { [versionKey]: version, [clientCapabilitiesKey]: {} } }

	const bodyText = JSON.stringify({ jsonrpc: '2.0', id, method, params: bodyParams })

	return { headers, bodyText }
}

export function expectProtocolError(response: McpReply, status: number, code: number): void {
	expect(response).toMatchObject({ status, audit: { outcome: 'protocol_error' } })
	expect(JSON.parse(response.body ?? 'null')).toMatchObject({ jsonrpc: '2.0', error: { code } })
}

type TestArgs = Readonly<Record<string, JsonValue | undefined>>

export async function post(
	method: string,
	params?: { name: string; arguments: TestArgs | undefined },
	overrides: Partial<McpPorts> = {},
): Promise<McpReply> {
	return handleMcp(
		{
			bodyText: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
			headers: new Headers({ 'MCP-Protocol-Version': '2025-11-25' }),
		},
		{ ...unusedPorts, ...overrides },
	)
}

export async function call(
	name: string,
	args: TestArgs | undefined,
	overrides?: Partial<McpPorts>,
): Promise<McpReply> {
	return post('tools/call', { name, arguments: args }, overrides)
}

const resultPayload = v.object({ result: v.object({ structuredContent: v.unknown() }) })

export function expectData(response: McpReply, data: ToolPayload, isError = false): void {
	expect(response).toMatchObject({ status: 200, audit: { outcome: isError ? 'tool_error' : 'ok' } })
	const body: unknown = JSON.parse(response.body ?? 'null')
	const { result } = v.parse(resultPayload, body)

	expect(body).toEqual({
		jsonrpc: '2.0',
		id: 1,
		result: {
			content: [{ type: 'text', text: JSON.stringify(result.structuredContent) }],
			structuredContent: data,
			...(isError && { isError: true }),
		},
	})
}

export function expectToolError(response: McpReply, error: string, field: string): void {
	const issues: unknown = expect.arrayContaining([expect.stringContaining(field)])

	expect(response).toMatchObject({ status: 200, audit: { outcome: 'tool_error' } })
	expect(JSON.parse(response.body ?? 'null')).toMatchObject({
		result: {
			isError: true,
			structuredContent: {
				error,
				issues,
			},
		},
	})
}
