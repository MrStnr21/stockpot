// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { instanceAuth } from '#/server/auth'
import { config } from '#/server/config'
import { withSecurityHeaders } from '#/server/headers'
import { jsonError, type RouteContext } from '#/server/http'
import { log } from '#/server/log'
import { requestGate, type RequestGate } from '#/server/owner-data/gate'
import {
	isCrossSite,
	type CookieJar,
	type OwnerResolver,
	type ResolverContext,
} from '#/server/policy'
import { createRateLimiter } from '#/server/rate-limit'

export interface MiddlewareOptions {
	readonly resolveOwner: OwnerResolver
	readonly publicOrigin: string
	readonly gate?: RequestGate
}

type Next = () => Promise<Response>

type Middleware = (
	context: RouteContext & {
		readonly isPrerendered: boolean
		readonly cookies: CookieJar
		readonly routePattern: string
	},
	next: Next,
) => Promise<Response>

const internalError = { code: 'internal', message: 'Something went wrong on the server.' }

const notFound = { code: 'not_found', message: 'There is no such API route.' }

/**
 * API clients read JSON, so on `/api/*` Astro's HTML 404 page for an unknown path and its HTML 500
 * page become JSON errors that echo nothing of the failure; Astro has logged the error already.
 * A JSON answer from a route, such as its own 404, passes unchanged.
 */
function toApiResponse(response: Response) {
	if (response.headers.get('content-type')?.startsWith('application/json') === true) {
		return response
	}

	if (response.status === 404) {
		return jsonError(404, notFound)
	}

	return response.status >= 500 ? jsonError(500, internalError) : response
}

function rateLimited(seconds: number) {
	const response = jsonError(429, {
		code: 'rate_limited',
		message: `Too many requests; try again in ${seconds} s.`,
	})

	response.headers.set('retry-after', `${seconds}`)

	return response
}

/**
 * Runs before every request: refuses one sent from another site, then puts the owner on
 * `Astro.locals` and checks the owner's API rate limits. On `/api/*` every error is JSON.
 */
export function createMiddleware({
	resolveOwner,
	publicOrigin,
	gate,
}: MiddlewareOptions): Middleware {
	const retryAfter = createRateLimiter()

	return async (context, next) => {
		const { locals, routePattern } = context

		locals.owner = null

		// Prerendering has no request to judge, and nobody is signed in.
		if (context.isPrerendered) {
			return next()
		}

		function secure(response: Response, isPrivate: boolean) {
			const secured = withSecurityHeaders(response, { publicOrigin, isPrivate })

			// Auth, the erase gate and rate limits can answer before the MCP handler.
			if (routePattern === '/api/mcp') {
				secured.headers.set('cache-control', 'no-store')
			}

			return secured
		}

		if (isCrossSite(context.request, publicOrigin)) {
			return secure(
				jsonError(403, {
					code: 'cross_site',
					message: 'Requests from another site are refused.',
				}),
				false,
			)
		}

		const { pathname } = new URL(context.request.url)

		// Probes can read during an erase without going through auth and rotating a session.
		if (pathname === '/healthz' || pathname === '/metrics') {
			return secure(await next(), false)
		}

		const leave = gate?.enter()

		if (leave === null) {
			const response = jsonError(503, { code: 'erasing', message: 'An erase is in progress.' })

			response.headers.set('retry-after', '5')

			return secure(response, true)
		}

		const api = pathname.startsWith('/api/')
		let response: Response

		try {
			locals.owner = (await resolveOwner(context)) ?? null

			const seconds =
				locals.owner === null
					? null
					: retryAfter(context.request.method.toUpperCase(), context.routePattern, locals.owner.via)

			response = seconds === null ? await next() : rateLimited(seconds)
			response = api ? toApiResponse(response) : response
		} catch (error) {
			if (!api) {
				throw error
			}

			// The path without its query, which could carry something private.
			log.error('A request failed', {
				method: context.request.method,
				path: pathname,
				// oxlint-disable-next-line configg/prefer-template-coercion -- A thrown value may be a symbol, and a template literal throws on one.
				error: error instanceof Error ? error : String(error),
			})

			response = jsonError(500, internalError)
		} finally {
			leave?.()
		}

		return secure(response, locals.owner !== null)
	}
}

async function resolveInstanceOwner(context: ResolverContext) {
	const auth = await instanceAuth()

	return auth.resolveOwner(context)
}

export const onRequest = createMiddleware({
	resolveOwner: resolveInstanceOwner,
	publicOrigin: config.publicOrigin,
	gate: requestGate,
})
