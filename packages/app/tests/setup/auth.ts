// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { faker } from '@faker-js/faker'

import { createMiddleware } from '#/middleware'
import { createAuth, type Auth } from '#/server/auth'
import { sessionCookie, startSession } from '#/server/auth/sessions'
import { owner } from '#/server/db/schema/auth'
import type { RouteContext } from '#/server/http'
import type { RequestGate } from '#/server/owner-data/gate'
import type { ResolverContext } from '#/server/policy'

import { createCookieJar, nextRequestCookies, type TestCookieJar } from './cookies'
import type { TestDb } from './db'

export interface SignedInInstance {
	readonly auth: Auth
	/** The cookies of a browser where the owner is signed in; pass `nextRequestCookies(session)`. */
	readonly session: TestCookieJar
}

/** An instance on `db` whose owner exists and is signed in in one browser. */
export function signedInInstance(db: TestDb, publicOrigin: string): SignedInInstance {
	const auth = createAuth({
		db,
		publicOrigin,
		announce() {
			// The owner exists from the start, so no setup code is ever printed.
		},
	})

	const browser = createCookieJar()

	db.insert(owner)
		.values({ id: 1, passwordHash: faker.string.alphanumeric(32) })
		.run()
	startSession({ db, cookies: browser, cookie: sessionCookie(publicOrigin) })

	return { auth, session: nextRequestCookies(browser) }
}

/** Sets up the owner through auth so the password, browser and session can be checked. */
export async function setUpInstance(
	db: TestDb,
	publicOrigin: string,
): Promise<SignedInInstance & { password: string }> {
	let code = ''

	const auth = createAuth({
		db,
		publicOrigin,
		announce(message) {
			code = /setup code (?<code>[0-9A-Z-]{19})/u.exec(message)?.groups?.code ?? ''
		},
	})

	auth.needsSetup()
	const password = faker.internet.password({ length: 16 })
	const setup = createCookieJar()

	await auth.setUp(setup, { code, password })

	return { auth, password, session: nextRequestCookies(setup) }
}

export interface RouteRequest {
	readonly request: Request
	/** The cookies the request carries; none by default. */
	readonly cookies?: TestCookieJar
	/** The route's parameters, such as `{ id: '7' }` for `[id].ts`. */
	readonly params?: Readonly<Record<string, string | undefined>>
}

export type RouteHandler = (
	context: RouteContext & ResolverContext & { readonly params: RouteRequest['params'] & object },
) => Promise<Response>

/** Sends a request through the middleware, as the server does, and on to the route's handler. */
export async function sendThroughMiddleware(
	{
		auth,
		publicOrigin,
		gate,
	}: { readonly auth: Auth; readonly publicOrigin: string; readonly gate?: RequestGate },
	{ request, cookies = createCookieJar(), params = {} }: RouteRequest,
	handler: RouteHandler,
): Promise<Response> {
	const middleware = createMiddleware({ resolveOwner: auth.resolveOwner, publicOrigin, gate })
	const routePattern = new URL(request.url).pathname
	const context = { request, routePattern, locals: {}, cookies, params, isPrerendered: false }

	return middleware(context, async () => handler(context))
}
