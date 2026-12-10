// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { handleMcp, type McpReply } from '#/features/integrations/mcp/server'
import { instanceMcpPorts } from '#/instance-mcp'
import { HttpError, readText, route, type RouteContext } from '#/server/http'
import { log } from '#/server/log'

const noStore = { 'cache-control': 'no-store' }

function methodNotAllowed() {
	return Response.json(
		{ error: { code: 'method_not_allowed', message: 'Send MCP requests with POST.' } },
		{ status: 405, headers: { ...noStore, allow: 'POST' } },
	)
}

export const GET = route.public<RouteContext>(methodNotAllowed)

export const DELETE = route.public<RouteContext>(methodNotAllowed)

export const POST = route.authorized<RouteContext>(async ({ request }, owner) => {
	const started = performance.now()
	let audit: McpReply['audit'] = { method: 'unknown', outcome: 'protocol_error', count: 0 }

	try {
		const { headers } = request

		if (headers.has('origin') || headers.has('sec-fetch-site')) {
			return Response.json(
				{ jsonrpc: '2.0', error: { code: -32_600, message: 'Browser requests are refused.' } },
				{ status: 403, headers: noStore },
			)
		}

		if (owner.via !== 'device') {
			return Response.json(
				{ error: { code: 'device_token_required', message: 'Sign in with a device token.' } },
				{ status: 403, headers: noStore },
			)
		}

		const bodyText = await readText(request)
		const ports = await instanceMcpPorts(request.signal)

		const {
			body,
			status,
			headers: replyHeaders,
			audit: fields,
		} = await handleMcp({ headers, bodyText }, ports)

		audit = fields

		return new Response(body, { status, headers: replyHeaders })
	} catch (error) {
		if (error instanceof HttpError && (error.status === 413 || error.status === 415)) {
			const response = error.toResponse()

			response.headers.set('cache-control', 'no-store')

			return response
		}

		// Database and stream errors can contain request values.
		return Response.json(
			{ error: { code: 'internal', message: 'Something went wrong on the server.' } },
			{ status: 500, headers: noStore },
		)
	} finally {
		log.info('MCP call', { ...audit, ms: Math.round(performance.now() - started) })
	}
})
