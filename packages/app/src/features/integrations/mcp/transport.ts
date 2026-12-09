// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import * as v from 'valibot'

export const modernVersion = '2026-07-28'

export const legacyVersions = ['2025-11-25', '2025-06-18'] as const

export const supportedVersions = [modernVersion, ...legacyVersions]

const versionKey = 'io.modelcontextprotocol/protocolVersion'

const clientCapabilitiesKey = 'io.modelcontextprotocol/clientCapabilities'

const metaKey = '_meta'

export const rpcId = v.union([v.string(), v.pipe(v.number(), v.integer())])

const objectEntries = v.looseObject({})

export type RpcArguments = Readonly<v.InferOutput<typeof objectEntries>>

// Valibot's object schemas also accept arrays. JSON-RPC uses JSON objects here.
export const jsonObject = v.custom<RpcArguments>(
	(value) => !Array.isArray(value) && v.is(objectEntries, value),
)

export const envelope = v.strictObject({
	jsonrpc: v.literal('2.0'),
	id: v.optional(rpcId),
	method: v.string(),
	params: v.optional(jsonObject),
})

export type RpcRequest = v.InferOutput<typeof envelope>

export interface RpcError {
	readonly code: number
	readonly message: string
	readonly data?: { supported: readonly string[]; requested?: string }
}

const plainHeader = /^[\t -~]+$/u

const base64Header = /^=\?base64\?(?<encoded>.*)\?=$/u

const base64Bytes = /^[A-Za-z0-9+/]+=*$/u

function decodeName(value: string | null): string | undefined {
	if (value === null || !plainHeader.test(value)) {
		return undefined
	}

	const match = base64Header.exec(value)

	if (match === null) {
		return value
	}

	const [, encoded] = match

	if (!base64Bytes.test(encoded)) {
		return undefined
	}

	try {
		const bytes = Uint8Array.fromBase64(encoded, { lastChunkHandling: 'strict' })

		return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes)
	} catch {
		return undefined
	}
}

function headerMismatch(header: string): RpcError {
	return { code: -32_020, message: `Missing, malformed or mismatched ${header} header.` }
}

function validateNameHeader(request: RpcRequest, headers: Headers): RpcError | undefined {
	if (
		request.method !== 'tools/call' &&
		request.method !== 'prompts/get' &&
		request.method !== 'resources/read'
	) {
		return undefined
	}

	const value = request.params?.[request.method === 'resources/read' ? 'uri' : 'name']

	if (!v.is(v.string(), value)) {
		return { code: -32_602, message: 'A name or URI is required for this method.' }
	}

	return decodeName(headers.get('Mcp-Name')) === value ? undefined : headerMismatch('Mcp-Name')
}

export function isLegacyVersion(
	version: string | null,
): version is (typeof legacyVersions)[number] {
	return legacyVersions.some((supported) => supported === version)
}

export function hasModernHeaders(headers: Headers): boolean {
	const version = headers.get('MCP-Protocol-Version')

	return version === modernVersion || (headers.has('Mcp-Method') && !isLegacyVersion(version))
}

export function isModern(request: RpcRequest, headers: Headers): boolean {
	const meta = request.params?.[metaKey]

	return (
		(v.is(jsonObject, meta) &&
			(Object.hasOwn(meta, versionKey) || Object.hasOwn(meta, clientCapabilitiesKey))) ||
		request.method === 'server/discover' ||
		(request.method !== 'initialize' && hasModernHeaders(headers))
	)
}

const modernMeta = v.object({ [versionKey]: v.string(), [clientCapabilitiesKey]: jsonObject })

export function validateModern(request: RpcRequest, headers: Headers): RpcError | undefined {
	const versionHeader = headers.get('MCP-Protocol-Version')

	if (versionHeader === null || !plainHeader.test(versionHeader)) {
		return headerMismatch('MCP-Protocol-Version')
	}

	const methodHeader = headers.get('Mcp-Method')

	if (methodHeader === null || !plainHeader.test(methodHeader) || request.method !== methodHeader) {
		return headerMismatch('Mcp-Method')
	}

	const meta = v.safeParse(modernMeta, request.params?.[metaKey])

	if (!meta.success) {
		return {
			code: -32_602,
			message: 'Request metadata must include the protocol version and client capabilities object.',
		}
	}

	const { [versionKey]: version } = meta.output

	if (version !== versionHeader) {
		return headerMismatch('MCP-Protocol-Version')
	}

	if (version !== modernVersion) {
		return {
			code: -32_022,
			message: 'Unsupported protocol version.',
			data: { supported: supportedVersions, requested: version },
		}
	}

	return validateNameHeader(request, headers)
}

export const initializeParams = v.object({
	protocolVersion: v.string(),
	capabilities: jsonObject,
	clientInfo: v.object({ name: v.string(), version: v.string() }),
})

export const callParams = v.object({ name: v.string(), arguments: v.optional(v.unknown()) })
