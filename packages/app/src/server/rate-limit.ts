// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { log } from './log'
import type { Owner } from './policy'

interface Rule {
	readonly name: string
	readonly limit: number
	readonly windowMs: number
	readonly matches: (method: string, routePattern: string) => boolean
}

const minute = 60_000

const researchRoutes = new Set([
	'/api/notes/research',
	'/api/notes/[id]/research',
	'/api/notes/[id]/deeper',
])

const readMethods = new Set(['GET', 'HEAD', 'OPTIONS'])

const rules: readonly Rule[] = [
	{
		name: 'suggest',
		limit: 60,
		windowMs: minute,
		matches: (method, routePattern) => method === 'POST' && routePattern === '/api/suggest',
	},
	{
		name: 'research',
		limit: 30,
		windowMs: minute,
		matches: (method, routePattern) => method === 'POST' && researchRoutes.has(routePattern),
	},
	{
		name: 'shortcut',
		limit: 30,
		windowMs: minute,
		matches: (method, routePattern) => method === 'POST' && routePattern === '/api/shortcut',
	},
	{
		name: 'mcp',
		limit: 120,
		windowMs: minute,
		matches: (method, routePattern) => method === 'POST' && routePattern === '/api/mcp',
	},
	{
		name: 'write',
		limit: 240,
		windowMs: minute,
		matches: (method, routePattern) => !readMethods.has(method) && routePattern.startsWith('/api/'),
	},
]

interface Window {
	readonly endsAt: number
	count: number
	warned: boolean
}

export function createRateLimiter() {
	// A bucket per rule and credential type keeps memory bounded and leaves the web session its own quota.
	const windows = new Map<string, Window>()

	/** Allows the request (null) or returns whole seconds until it can be retried. */
	return function retryAfter(
		method: string,
		routePattern: string,
		via: Owner['via'],
	): number | null {
		const rule = rules.find((candidate) => candidate.matches(method, routePattern))

		if (rule === undefined) {
			return null
		}

		const key = `${rule.name}:${via}`
		const now = Date.now()
		const window = windows.get(key)

		if (window === undefined || now >= window.endsAt || window.endsAt - now > rule.windowMs) {
			windows.set(key, { endsAt: now + rule.windowMs, count: 1, warned: false })

			return null
		}

		if (window.count < rule.limit) {
			window.count += 1

			return null
		}

		if (!window.warned) {
			window.warned = true
			log.warn('Rate limit reached', { rule: rule.name, via })
		}

		return Math.ceil((window.endsAt - now) / 1000)
	}
}
