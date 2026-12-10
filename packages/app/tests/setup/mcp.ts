// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import type { JsonValue } from '#/server/engines/contract'

export const modernVersion = '2026-07-28'

export const legacyVersion = '2025-11-25'

export type McpVersion = typeof modernVersion | typeof legacyVersion

export type McpParams = Readonly<Record<string, JsonValue>> & { readonly name?: string }

interface McpMessage {
	readonly headers: Headers
	readonly body: string
}

export function mcpMessage(
	version: McpVersion,
	method: string,
	params: McpParams = {},
): McpMessage {
	const modern = version === modernVersion

	const headers = new Headers({
		'content-type': 'application/json',
		accept: 'application/json, text/event-stream',
		'mcp-protocol-version': version,
	})

	if (modern) {
		headers.set('mcp-method', method)

		if (method === 'tools/call' && params.name !== undefined) {
			headers.set('mcp-name', params.name)
		}
	}

	const payload = {
		jsonrpc: '2.0',
		...(method !== 'notifications/initialized' && { id: 1 }),
		method,
		params: modern
			? {
					...params,
					_meta: {
						'io.modelcontextprotocol/protocolVersion': version,
						'io.modelcontextprotocol/clientCapabilities': {},
					},
				}
			: params,
	}

	return { headers, body: JSON.stringify(payload) }
}
