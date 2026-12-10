// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import * as v from 'valibot'

type Method = 'getUpdates' | 'sendMessage' | 'editMessageText' | 'answerCallbackQuery'

type ErrorCode = 'http' | 'api' | 'network' | 'timeout' | 'too_large' | 'invalid'

interface ErrorDetails {
	readonly status?: number | undefined
	readonly retryAfter?: number | undefined
}

const maxBodyBytes = 2 * 1024 * 1024

export class TelegramError extends Error {
	public override readonly name = 'TelegramError'

	public readonly method: Method

	public readonly status: number | undefined

	public readonly code: ErrorCode

	public readonly retryAfter: number | undefined

	public constructor(method: Method, code: ErrorCode, details: ErrorDetails = {}) {
		super(`Telegram ${method} failed (${code})`)

		this.method = method
		this.status = details.status
		this.code = code
		this.retryAfter = details.retryAfter
	}
}

export interface ReplyMarkup {
	readonly inline_keyboard: readonly (readonly {
		readonly text: string
		readonly callback_data: string
	}[])[]
}

interface MessageReply {
	readonly chat_id: number
	readonly text: string
	readonly link_preview_options: { readonly is_disabled: true }
}

export interface SendMessage extends MessageReply {
	readonly reply_parameters: { readonly message_id: number }
	readonly reply_markup?: ReplyMarkup
}

export interface EditMessage extends MessageReply {
	readonly message_id: number
	readonly reply_markup: ReplyMarkup
}

export interface AnswerCallback {
	readonly callback_query_id: string
	readonly text: string
}

export interface TelegramClient {
	readonly getUpdates: (
		offset: number | undefined,
		signal: AbortSignal,
	) => Promise<readonly unknown[]>
	readonly sendMessage: (request: SendMessage, signal: AbortSignal) => Promise<void>
	readonly editMessageText: (request: EditMessage, signal: AbortSignal) => Promise<void>
	readonly answerCallbackQuery: (request: AnswerCallback, signal: AbortSignal) => Promise<void>
}

interface ClientOptions {
	readonly fetch?: (url: string, init: RequestInit) => Promise<Response>
	readonly timeout?: (ms: number) => AbortSignal
}

const successEnvelope = v.object({ ok: v.literal(true), result: v.nonOptional(v.unknown()) })

const retryAfterSchema = v.pipe(v.number(), v.finite())

const responseParameters = v.object({ retry_after: v.optional(retryAfterSchema) })

const errorEnvelope = v.object({
	ok: v.literal(false),
	error_code: v.pipe(v.number(), v.safeInteger()),
	parameters: v.optional(responseParameters),
})

const envelope = v.variant('ok', [successEnvelope, errorEnvelope])

interface GetUpdates {
	readonly offset: number | undefined
	readonly limit: number
	readonly timeout: number
	readonly allowed_updates: readonly string[]
}

interface ApiRequest {
	readonly method: Method
	readonly payload: GetUpdates | SendMessage | EditMessage | AnswerCallback
}

const updates = v.array(v.unknown())

async function readBody(response: Response, controller: AbortController): Promise<string | null> {
	const reader = response.body?.getReader()

	if (!reader) {
		return ''
	}

	const decoder = new TextDecoder()
	let total = 0
	let body = ''

	try {
		let chunk = await reader.read()

		while (!chunk.done) {
			total += chunk.value.byteLength

			if (total > maxBodyBytes) {
				controller.abort()
				// A stub or a non-fetch stream may not follow the abort signal.
				reader.cancel().catch(() => null)

				return null
			}

			body += decoder.decode(chunk.value, { stream: true })
			// oxlint-disable-next-line eslint/no-await-in-loop -- Read and bound one response sequentially.
			chunk = await reader.read()
		}
	} finally {
		reader.releaseLock()
	}

	return body + decoder.decode()
}

function readEnvelope(body: string): v.InferOutput<typeof envelope> | null {
	try {
		const json: unknown = JSON.parse(body)

		const parsed = v.safeParse(envelope, json)

		return parsed.success ? parsed.output : null
	} catch {
		return null
	}
}

function replyError(method: Method, status: number, result: v.InferOutput<typeof envelope> | null) {
	const refusal = result?.ok === false ? result : undefined
	const retryAfter = refusal?.parameters?.retry_after

	if (status < 200 || status >= 300) {
		return new TelegramError(method, 'http', { status, retryAfter })
	}

	return refusal
		? new TelegramError(method, 'api', { status: refusal.error_code, retryAfter })
		: new TelegramError(method, 'invalid', { status })
}

export function createTelegramClient(
	token: string,
	{ fetch: request = fetch, timeout = (ms) => AbortSignal.timeout(ms) }: ClientOptions = {},
): TelegramClient {
	async function call(
		{ method, payload }: ApiRequest,
		stop: AbortSignal,
	): Promise<v.InferOutput<typeof successEnvelope>> {
		const deadline = timeout(method === 'getUpdates' ? 65_000 : 10_000)
		const controller = new AbortController()
		const signal = AbortSignal.any([stop, deadline, controller.signal])
		let response: Response | undefined
		let body: string | null

		try {
			signal.throwIfAborted()
			response = await request(`https://api.telegram.org/bot${token}/${method}`, {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify(payload),
				redirect: 'error',
				signal,
			})
			body = await readBody(response, controller)
		} catch {
			// A fetch failure can carry the token-bearing URL. Build the error from scratch.
			const status = response?.status

			if (response?.ok === false) {
				throw new TelegramError(method, 'http', { status })
			}

			throw new TelegramError(method, deadline.aborted ? 'timeout' : 'network', { status })
		}

		if (body === null) {
			throw new TelegramError(method, 'too_large', { status: response.status })
		}

		const result = readEnvelope(body)

		if (!response.ok || result?.ok !== true) {
			throw replyError(method, response.status, result)
		}

		return result
	}

	return {
		async getUpdates(offset, signal) {
			const response = await call(
				{
					method: 'getUpdates',
					payload: {
						offset,
						limit: 20,
						timeout: 50,
						allowed_updates: ['message', 'callback_query'],
					},
				},
				signal,
			)

			const result = v.safeParse(updates, response.result)

			if (!result.success) {
				throw new TelegramError('getUpdates', 'invalid')
			}

			return result.output
		},
		async sendMessage(payload, signal) {
			await call({ method: 'sendMessage', payload }, signal)
		},
		async editMessageText(payload, signal) {
			await call({ method: 'editMessageText', payload }, signal)
		},
		async answerCallbackQuery(payload, signal) {
			await call({ method: 'answerCallbackQuery', payload }, signal)
		},
	}
}
