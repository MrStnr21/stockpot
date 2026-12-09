// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import {
	afterEach,
	beforeEach,
	describe,
	expect,
	it,
	mock,
	setSystemTime,
	spyOn,
	type Mock,
} from 'bun:test'
import { faker } from '@faker-js/faker'
import { signedInInstance, type SignedInInstance } from '#tests/setup/auth'
import { createCookieJar, nextRequestCookies } from '#tests/setup/cookies'
import { createTestDb } from '#tests/setup/db'

import { route, type RouteContext } from '#/server/http'
import { log, type Logger } from '#/server/log'

import { createMiddleware } from './middleware'

const publicOrigin = 'https://stockpot.example.ts.net'

describe('middleware rate limits', () => {
	let signedIn: SignedInInstance
	let middleware: ReturnType<typeof createMiddleware>
	let device: ReturnType<SignedInInstance['auth']['devices']['create']>
	let next: Mock<() => Promise<Response>>
	let logged: Mock<Logger['warn']>

	beforeEach(async () => {
		setSystemTime(new Date())
		logged = spyOn(log, 'warn').mockImplementation(() => {
			// Keeps the expected warnings out of the test output.
		})

		const { db } = await createTestDb()

		signedIn = signedInInstance(db, publicOrigin)
		middleware = createMiddleware({ resolveOwner: signedIn.auth.resolveOwner, publicOrigin })
		device = signedIn.auth.devices.create(faker.word.noun())
		next = mock(async () => new Response('page'))
	})

	afterEach(() => {
		setSystemTime()
		logged.mockRestore()
	})

	function makeContext(
		method: string,
		path: string,
		{
			via = 'session',
			routePattern = path,
		}: {
			readonly via?: 'device' | 'session' | 'anonymous'
			readonly routePattern?: string
		} = {},
	) {
		const headers = new Headers()

		if (via === 'device') {
			headers.set('authorization', `Bearer ${device.token}`)
		}

		if (via === 'session') {
			headers.set('origin', publicOrigin)
		}

		return {
			request: new Request(`${publicOrigin}${path}`, { method, headers }),
			routePattern,
			locals: { owner: null },
			cookies: via === 'session' ? nextRequestCookies(signedIn.session) : createCookieJar(),
			isPrerendered: false,
		}
	}

	async function fillQuota(count: number, path: string, via: 'device' | 'session') {
		const responses = await Promise.all(
			Array.from({ length: count }, async () =>
				middleware(makeContext('POST', path, { via }), next),
			),
		)

		expect(responses.map(({ status }) => status)).toEqual(Array.from({ length: count }, () => 200))
	}

	it('counts a trailing slash against the device quota and leaves the session quota available', async () => {
		await fillQuota(60, '/api/suggest', 'device')

		const refused = await middleware(
			makeContext('POST', '/api/suggest/', { via: 'device', routePattern: '/api/suggest' }),
			next,
		)

		expect(refused.status).toBe(429)
		expect(Object.fromEntries(refused.headers)).toMatchObject({
			'retry-after': '60',
			'cache-control': 'private',
			'x-content-type-options': 'nosniff',
			'content-security-policy': "default-src 'none'; frame-ancestors 'none'",
		})
		expect(await refused.json()).toEqual({
			error: { code: 'rate_limited', message: 'Too many requests; try again in 60 s.' },
		})
		expect(next).toHaveBeenCalledTimes(60)

		const allowed = await middleware(makeContext('POST', '/api/suggest'), next)

		expect(allowed.status).toBe(200)
	})

	it('allows a web session to revoke a device after its write quota is exhausted', async () => {
		await fillQuota(240, '/api/notes', 'device')

		const refused = await middleware(makeContext('POST', '/api/notes', { via: 'device' }), next)

		expect(refused.status).toBe(429)

		const context = makeContext('DELETE', `/api/devices/${device.device.id}`, {
			routePattern: '/api/devices/[id]',
		})

		const revoke = route.session<RouteContext>(() => {
			signedIn.auth.devices.revoke(device.device.id)

			return new Response(null, { status: 204 })
		})

		const response = await middleware(context, async () => revoke(context))

		expect(response.status).toBe(204)
		expect(signedIn.auth.devices.list()).toEqual([])
	})

	it('answers 429 on the 121st device MCP request and leaves Shortcut open', async () => {
		await fillQuota(120, '/api/mcp', 'device')

		const refused = await middleware(makeContext('POST', '/api/mcp', { via: 'device' }), next)

		expect([
			refused.status,
			refused.headers.get('retry-after'),
			refused.headers.get('cache-control'),
		]).toEqual([429, '60', 'no-store'])
		expect(next).toHaveBeenCalledTimes(120)

		const shortcut = await middleware(makeContext('POST', '/api/shortcut', { via: 'device' }), next)
		const session = await middleware(makeContext('POST', '/api/mcp', { via: 'session' }), next)

		expect([shortcut.status, session.status]).toEqual([200, 200])
	})

	it('exempts read methods, pages and anonymous requests from an exhausted write quota', async () => {
		await fillQuota(240, '/api/notes', 'session')

		const refused = await middleware(makeContext('POST', '/api/notes'), next)

		expect(refused.status).toBe(429)

		const allowedContexts = [
			makeContext('GET', '/api/notes'),
			makeContext('HEAD', '/api/notes'),
			makeContext('OPTIONS', '/api/notes'),
			makeContext('GET', '/today'),
			makeContext('POST', '/signin'),
			makeContext('POST', '/setup'),
			makeContext('POST', '/signout'),
			makeContext('GET', '/healthz'),
			makeContext('GET', '/metrics'),
		]

		const allowed = await Promise.all(
			allowedContexts.map(async (context) => middleware(context, next)),
		)

		expect(allowed.map(({ status }) => status)).toEqual(allowedContexts.map(() => 200))

		const anonymous = makeContext('POST', '/api/notes', { via: 'anonymous' })
		const authorized = route.authorized<RouteContext>(() => new Response('saved'))
		const response = await middleware(anonymous, async () => authorized(anonymous))

		expect(response.status).toBe(401)
	})
})
