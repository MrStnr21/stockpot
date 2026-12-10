// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { describe, expect, it } from 'bun:test'

import { createTelegramClient, TelegramError, type TelegramClient } from './api'
import { fakeToken } from './test-factories'

const description = 'sensitive provider description'

function refusal(status: number, retryAfter?: number) {
	return Response.json({
		ok: false,
		error_code: status,
		description,
		parameters: { retry_after: retryAfter },
	})
}

async function pollError(client: TelegramClient): Promise<TelegramError> {
	try {
		await client.getUpdates(undefined, new AbortController().signal)
	} catch (error) {
		if (error instanceof TelegramError) {
			return error
		}

		throw error
	}

	throw new Error('Expected the poll to fail')
}

describe('Telegram Bot API client', () => {
	it('uses the fixed HTTPS host, exact method paths, POST JSON and fail-closed redirects', async () => {
		const requests: { url: string; init: RequestInit }[] = []
		const deadlines: number[] = []
		const { signal } = new AbortController()

		const client = createTelegramClient(fakeToken, {
			async fetch(url, init) {
				requests.push({ url, init })

				return Response.json({ ok: true, result: [] })
			},
			timeout(ms) {
				deadlines.push(ms)

				return new AbortController().signal
			},
		})

		const previews = { is_disabled: true } as const

		await client.getUpdates(undefined, signal)
		await client.getUpdates(12, signal)
		await client.sendMessage(
			{
				chat_id: 1,
				text: 'Saved.',
				reply_parameters: { message_id: 2 },
				link_preview_options: previews,
			},
			signal,
		)
		await client.editMessageText(
			{
				chat_id: 1,
				message_id: 2,
				text: 'Saved as Notes.',
				reply_markup: { inline_keyboard: [] },
				link_preview_options: previews,
			},
			signal,
		)
		await client.answerCallbackQuery(
			{ callback_query_id: 'query', text: 'Saved as Notes.' },
			signal,
		)

		expect(requests.map(({ url }) => url)).toEqual(
			['getUpdates', 'getUpdates', 'sendMessage', 'editMessageText', 'answerCallbackQuery'].map(
				(method) => `https://api.telegram.org/bot${fakeToken}/${method}`,
			),
		)
		expect(
			requests.map(({ init }) => [
				init.method,
				init.headers,
				init.redirect,
				init.signal instanceof AbortSignal,
			]),
		).toEqual(
			Array.from({ length: 5 }, () => [
				'POST',
				{ 'content-type': 'application/json' },
				'error',
				true,
			]),
		)
		expect(requests.map(({ init }) => init.body)).toEqual([
			JSON.stringify({ limit: 20, timeout: 50, allowed_updates: ['message', 'callback_query'] }),
			JSON.stringify({
				offset: 12,
				limit: 20,
				timeout: 50,
				allowed_updates: ['message', 'callback_query'],
			}),
			JSON.stringify({
				chat_id: 1,
				text: 'Saved.',
				reply_parameters: { message_id: 2 },
				link_preview_options: previews,
			}),
			JSON.stringify({
				chat_id: 1,
				message_id: 2,
				text: 'Saved as Notes.',
				reply_markup: { inline_keyboard: [] },
				link_preview_options: previews,
			}),
			JSON.stringify({ callback_query_id: 'query', text: 'Saved as Notes.' }),
		])
		expect(deadlines).toEqual([65_000, 65_000, 10_000, 10_000, 10_000])
	})

	it.each([401, 409, 500])('maps HTTP %s even without a JSON response', async (status) => {
		const client = createTelegramClient(fakeToken, {
			async fetch() {
				return new Response(description, { status })
			},
		})

		expect(await pollError(client)).toMatchObject({
			name: 'TelegramError',
			method: 'getUpdates',
			code: 'http',
			status,
		})
	})

	it.each([200, 429])(
		'reads retry_after on a refusal with HTTP status %s without copying the description',
		async (httpStatus) => {
			const client = createTelegramClient(fakeToken, {
				async fetch() {
					return new Response(refusal(429, 13).body, { status: httpStatus })
				},
			})

			const error = await pollError(client)

			expect(error).toMatchObject({
				method: 'getUpdates',
				status: 429,
				code: httpStatus === 200 ? 'api' : 'http',
				retryAfter: 13,
			})
			expect(error.message).not.toContain(description)
			expect(error.cause).toBeUndefined()
		},
	)

	it('creates a new network error without the request URL, message or cause from fetch', async () => {
		const client = createTelegramClient(fakeToken, {
			async fetch(url) {
				throw new Error(url, { cause: new Error(`${description} ${fakeToken}`) })
			},
		})

		const error = await pollError(client)

		expect(error).toMatchObject({
			code: 'network',
			message: 'Telegram getUpdates failed (network)',
		})
		expect(error.cause).toBeUndefined()
		expect(error.stack).not.toContain(fakeToken)
		expect(JSON.stringify(error)).not.toContain(description)
	})

	it('maps an aborted deadline to a timeout without copying its reason', async () => {
		const deadline = new AbortController()

		const client = createTelegramClient(fakeToken, {
			timeout: () => deadline.signal,
			async fetch(url, { signal }) {
				deadline.abort(new Error(url))
				signal?.throwIfAborted()

				return new Response()
			},
		})

		expect(await pollError(client)).toMatchObject({
			code: 'timeout',
			message: 'Telegram getUpdates failed (timeout)',
		})
	})

	it.each(['{broken', '{"ok":true}', '{"ok":true,"result":{}}'])(
		'maps invalid JSON or response shape (%s)',
		async (body) => {
			const client = createTelegramClient(fakeToken, {
				async fetch() {
					return new Response(body)
				},
			})

			expect(await pollError(client)).toMatchObject({
				code: 'invalid',
				method: 'getUpdates',
			})
		},
	)

	it('aborts and cancels a streaming response at 2 MiB + 1 bytes', async () => {
		let requestSignal: AbortSignal | null | undefined
		const cancelled = Promise.withResolvers<null>()

		const client = createTelegramClient(fakeToken, {
			async fetch(_url, init) {
				requestSignal = init.signal

				return new Response(
					new ReadableStream<Uint8Array>({
						start(stream) {
							stream.enqueue(new Uint8Array(2 * 1024 * 1024))
							stream.enqueue(new Uint8Array(1))
						},
						cancel() {
							cancelled.resolve(null)
						},
					}),
				)
			},
		})

		expect(await pollError(client)).toMatchObject({ code: 'too_large' })
		await cancelled.promise
		expect(requestSignal?.aborted).toBe(true)
	})
})
