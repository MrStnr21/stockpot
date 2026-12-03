// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { beforeEach, describe, expect, it, spyOn } from 'bun:test'

import { withSecurityHeaders } from './headers'

const publicOrigin = 'https://stockpot.example.ts.net'

describe('withSecurityHeaders', () => {
	it('sets the defaults for a private JSON response on HTTPS', () => {
		const response = withSecurityHeaders(Response.json({}), { publicOrigin, isPrivate: true })

		expect(Object.fromEntries(response.headers)).toMatchObject({
			'x-content-type-options': 'nosniff',
			'x-frame-options': 'DENY',
			'referrer-policy': 'same-origin',
			'cross-origin-opener-policy': 'same-origin',
			'permissions-policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
			'strict-transport-security': 'max-age=31536000',
			'content-security-policy': "default-src 'none'; frame-ancestors 'none'",
			'cache-control': 'private',
		})
	})

	it('omits HSTS on HTTP and the private cache default for a public response', () => {
		const response = withSecurityHeaders(new Response('OK'), {
			publicOrigin: 'http://stockpot.example.ts.net',
			isPrivate: false,
		})

		expect([
			response.headers.get('strict-transport-security'),
			response.headers.get('cache-control'),
		]).toEqual([null, null])
	})

	it('leaves the HTML policy to Astro even when Astro dev omits it', () => {
		const page = new Response('<h1>Today</h1>', {
			headers: { 'content-type': 'Text/HTML; charset=utf-8' },
		})

		const response = withSecurityHeaders(page, { publicOrigin, isPrivate: true })

		expect(response.headers.get('content-security-policy')).toBeNull()
	})

	it('keeps every header the route already set', () => {
		const headers = {
			'x-content-type-options': 'nosniff',
			'x-frame-options': 'SAMEORIGIN',
			'referrer-policy': 'no-referrer',
			'cross-origin-opener-policy': 'same-origin-allow-popups',
			'permissions-policy': 'camera=()',
			'strict-transport-security': 'max-age=3600',
			'content-security-policy': "default-src 'self'",
			'cache-control': 'no-store',
		}

		const response = withSecurityHeaders(Response.json({}, { headers }), {
			publicOrigin,
			isPrivate: true,
		})

		expect(Object.fromEntries(response.headers)).toMatchObject(headers)
	})

	describe('when the response headers are immutable', () => {
		let redirect: Response

		beforeEach(() => {
			redirect = new Response('Continue to sign-in', {
				status: 303,
				statusText: 'See Other',
				headers: { location: '/signin' },
			})

			// Bun allows mutation on Response.redirect(), so exercise the standard header guard.
			spyOn(redirect.headers, 'set').mockImplementation(() => {
				throw new TypeError('Headers are immutable')
			})
		})

		it('keeps the body, status and existing headers when it copies the response', async () => {
			const response = withSecurityHeaders(redirect, { publicOrigin, isPrivate: false })

			expect(response).not.toBe(redirect)
			expect(response).toMatchObject({ status: 303, statusText: 'See Other' })
			expect(Object.fromEntries(response.headers)).toMatchObject({
				location: '/signin',
				'x-content-type-options': 'nosniff',
			})
			expect(await response.text()).toBe('Continue to sign-in')
		})
	})
})
