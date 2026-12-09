// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { Buffer } from 'node:buffer'
import * as v from 'valibot'

import { appVersion } from '#/server/version'

import type { McpPorts } from './ports'
import type { ToolPayload } from './tool'
import { callTool, instructions, isToolName, listToolDefinitions } from './tools'
import {
	callParams,
	envelope,
	hasModernHeaders,
	initializeParams,
	isLegacyVersion,
	isModern,
	jsonObject,
	legacyVersions,
	rpcId,
	supportedVersions,
	validateModern,
	type RpcError,
	type RpcRequest,
} from './transport'

const capabilities = { tools: {} }

const serverInfo = { name: 'stockpot', version: appVersion }

const serverMeta = { 'io.modelcontextprotocol/serverInfo': serverInfo }

const cacheHints = { ttlMs: 0, cacheScope: 'private' }

type RequestId = v.InferOutput<typeof rpcId>

type Status = 200 | 202 | 400 | 404 | 500

type Outcome = 'ok' | 'tool_error' | 'protocol_error'

export interface McpReply {
	readonly status: Status
	readonly body: string | null
	readonly headers: Readonly<Record<string, string>>
	readonly audit: {
		readonly method: string
		readonly tool?: string
		readonly outcome: Outcome
		readonly count: number
	}
}

const methods = new Set([
	'initialize',
	'notifications/initialized',
	'ping',
	'server/discover',
	'tools/list',
	'tools/call',
])

interface ReplyInput {
	readonly status: Status
	readonly body: string | null
	readonly outcome?: Outcome
	readonly request?: RpcRequest
	readonly count?: number
}

function reply({ status, body, outcome = 'ok', request, count = 0 }: ReplyInput): McpReply {
	const method = request !== undefined && methods.has(request.method) ? request.method : 'unknown'
	const name = request?.params?.name
	const tool = v.is(v.string(), name) && isToolName(name) ? name : 'unknown'

	return {
		status,
		body,
		headers:
			body === null
				? { 'cache-control': 'no-store' }
				: { 'cache-control': 'no-store', 'content-type': 'application/json' },
		audit: { method, ...(method === 'tools/call' && { tool }), outcome, count },
	}
}

function reject(
	status: Status,
	error: RpcError,
	{ request, id = request?.id }: { request?: RpcRequest; id?: RequestId | null } = {},
): McpReply {
	const body = JSON.stringify({ jsonrpc: '2.0', id, error })

	return reply({ status, body, outcome: 'protocol_error', request })
}

function invalidParams(request: RpcRequest, message: string): McpReply {
	return reject(400, { code: -32_602, message }, { request })
}

function unknownMethod(request: RpcRequest, modern: boolean): McpReply {
	return reject(modern ? 404 : 200, { code: -32_601, message: 'Method not found.' }, { request })
}

const emptyResult: Readonly<Record<string, never>> = {}

type Result =
	| typeof emptyResult
	| {
			protocolVersion: string
			capabilities: typeof capabilities
			serverInfo: typeof serverInfo
			instructions: string
	  }
	| ({
			supportedVersions: readonly string[]
			capabilities: typeof capabilities
			instructions: string
	  } & typeof cacheHints)
	| ({ tools: ReturnType<typeof listToolDefinitions> } & Partial<typeof cacheHints>)
	| ReturnType<typeof toolResult>

function encodeResult(request: RpcRequest, modern: boolean, result: Result): string {
	return JSON.stringify({
		jsonrpc: '2.0',
		id: request.id,
		result: modern ? { resultType: 'complete', _meta: serverMeta, ...result } : result,
	})
}

function success(request: RpcRequest, modern: boolean, result: Result): McpReply {
	return reply({ status: 200, body: encodeResult(request, modern, result), request })
}

function initialize(request: RpcRequest): McpReply {
	const parsed = v.safeParse(initializeParams, request.params)

	if (!parsed.success) {
		return invalidParams(request, 'Invalid initialize parameters.')
	}

	const { protocolVersion } = parsed.output

	return success(request, false, {
		protocolVersion: isLegacyVersion(protocolVersion) ? protocolVersion : legacyVersions[0],
		capabilities,
		serverInfo,
		instructions,
	})
}

function toolResult(data: ToolPayload, isError: boolean) {
	return {
		content: [{ type: 'text', text: JSON.stringify(data) }],
		structuredContent: data,
		...(isError && { isError: true }),
	}
}

const maxReplyBytes = 256 * 1024

async function invokeTool(
	request: RpcRequest,
	modern: boolean,
	ports: McpPorts,
): Promise<McpReply> {
	const parsed = v.safeParse(callParams, request.params)

	if (!parsed.success) {
		return invalidParams(request, 'A tool name is required.')
	}

	const { name, arguments: args = {} } = parsed.output

	if (!v.is(jsonObject, args)) {
		return invalidParams(request, 'Tool arguments must be an object.')
	}

	if (!isToolName(name)) {
		return invalidParams(request, 'Unknown tool.')
	}

	const { data, count, isError } = await callTool(name, args, ports)
	const body = encodeResult(request, modern, toolResult(data, isError))

	if (Buffer.byteLength(body) > maxReplyBytes) {
		return reply({
			status: 200,
			body: encodeResult(request, modern, toolResult({ error: 'too_large' }, true)),
			outcome: 'tool_error',
			request,
			count: name === 'notes_list' ? 0 : count,
		})
	}

	return reply({ status: 200, body, outcome: isError ? 'tool_error' : 'ok', request, count })
}

async function dispatch(request: RpcRequest, modern: boolean, ports: McpPorts): Promise<McpReply> {
	if (request.id === undefined) {
		if (!modern && request.method === 'notifications/initialized') {
			return reply({ status: 202, body: null, request })
		}

		return reject(400, { code: -32_600, message: 'Unsupported notification.' }, { request })
	}

	switch (request.method) {
		case 'initialize': {
			return modern ? unknownMethod(request, true) : initialize(request)
		}

		case 'ping': {
			return modern ? unknownMethod(request, true) : success(request, false, emptyResult)
		}

		case 'server/discover': {
			return success(request, true, {
				supportedVersions,
				capabilities,
				instructions,
				...cacheHints,
			})
		}

		case 'tools/list': {
			if (request.params?.cursor !== undefined) {
				return invalidParams(request, 'Invalid tools/list cursor.')
			}

			return success(request, modern, { tools: listToolDefinitions(), ...(modern && cacheHints) })
		}

		case 'tools/call': {
			return invokeTool(request, modern, ports)
		}

		default: {
			return unknownMethod(request, modern)
		}
	}
}

export async function handleMcp(
	{ headers, bodyText }: { headers: Headers; bodyText: string },
	ports: McpPorts,
): Promise<McpReply> {
	const fallbackId = hasModernHeaders(headers) ? undefined : null
	let body: unknown

	try {
		body = JSON.parse(bodyText)
	} catch {
		return reject(400, { code: -32_700, message: 'Parse error.' }, { id: fallbackId })
	}

	const parsed = v.safeParse(envelope, body)

	if (!parsed.success) {
		const id = v.safeParse(v.object({ id: rpcId }), body)

		return reject(
			400,
			{ code: -32_600, message: 'Invalid request.' },
			{ id: id.success ? id.output.id : fallbackId },
		)
	}

	const request = parsed.output
	const modern = isModern(request, headers)

	if (modern) {
		const error = validateModern(request, headers)

		if (error !== undefined) {
			return reject(400, error, { request })
		}
	} else if (
		request.method !== 'initialize' &&
		!isLegacyVersion(headers.get('MCP-Protocol-Version'))
	) {
		return reject(
			400,
			{
				code: -32_600,
				message: 'A supported MCP-Protocol-Version header is required.',
				data: { supported: supportedVersions },
			},
			{ request },
		)
	}

	try {
		return await dispatch(request, modern, ports)
	} catch {
		return reject(500, { code: -32_603, message: 'Internal error.' }, { request })
	}
}
