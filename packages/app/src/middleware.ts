// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { instanceAuth } from '#/server/auth'
import { config } from '#/server/config'
import { withSecurityHeaders } from '#/server/headers'
import { jsonError, type RouteContext } from '#/server/http'
import { log } from '#/server/log'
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

function isApi(request: Request) {
	return new URL(request.url).pathname.startsWith('/api/')
}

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

	response.headers.set('retry-after', String(seconds))

	return response
}

/**
 * Runs before every request: refuses one sent from another site, then puts the owner on
 * `Astro.locals` and checks the owner's API rate limits. On `/api/*` every error is JSON.
 */
export function createMiddleware({ resolveOwner, publicOrigin }: MiddlewareOptions): Middleware {
	const retryAfter = createRateLimiter()

	return async (context, next) => {
		const { locals } = context

		locals.owner = null

		// Prerendering has no request to judge, and nobody is signed in.
		if (context.isPrerendered) {
			return next()
		}

		if (isCrossSite(context.request, publicOrigin)) {
			return withSecurityHeaders(
				jsonError(403, {
					code: 'cross_site',
					message: 'Requests from another site are refused.',
				}),
				{ publicOrigin, isPrivate: false },
			)
		}

		const api = isApi(context.request)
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
			const { pathname } = new URL(context.request.url)

			log.error('A request failed', {
				method: context.request.method,
				path: pathname,
				error: error instanceof Error ? error : String(error),
			})

			response = jsonError(500, internalError)
		}

		return withSecurityHeaders(response, { publicOrigin, isPrivate: locals.owner !== null })
	}
}

async function resolveInstanceOwner(context: ResolverContext) {
	const auth = await instanceAuth()

	return auth.resolveOwner(context)
}

export const onRequest = createMiddleware({
	resolveOwner: resolveInstanceOwner,
	publicOrigin: config.publicOrigin,
})
