// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { POST as shortcutPost } from '#/pages/api/shortcut'

import { sendThroughMiddleware, type SignedInInstance } from './auth'

export const shortcutTestOrigin = 'https://stockpot.test'

export async function postShortcutWithoutCredentials(): Promise<Response> {
	return shortcutPost({
		request: new Request(`${shortcutTestOrigin}/api/shortcut`, { method: 'POST' }),
		locals: {},
	})
}

export async function postOversizedShortcut(): Promise<Response> {
	const body = JSON.stringify({ v: 1, input: '界'.repeat(11_000), url: null, step: null })

	return shortcutPost({
		request: new Request(`${shortcutTestOrigin}/api/shortcut`, {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body,
		}),
		locals: { owner: { id: 1, via: 'device' } },
	})
}

export interface ShortcutRequestOptions {
	readonly bearer?: string
	readonly session?: boolean
	readonly mediaType?: string
}

export async function postShortcut(
	signedIn: SignedInInstance,
	body: string,
	{
		bearer,
		session = bearer === undefined,
		mediaType = 'application/json',
	}: ShortcutRequestOptions = {},
): Promise<Response> {
	const headers = new Headers({ 'content-type': mediaType })

	if (session) {
		headers.set('origin', shortcutTestOrigin)
	}

	if (bearer !== undefined) {
		headers.set('authorization', `Bearer ${bearer}`)
	}

	const request = new Request(`${shortcutTestOrigin}/api/shortcut`, {
		method: 'POST',
		headers,
		body,
	})

	return sendThroughMiddleware(
		{ auth: signedIn.auth, publicOrigin: shortcutTestOrigin },
		{ request, cookies: session ? signedIn.session : undefined },
		shortcutPost,
	)
}
