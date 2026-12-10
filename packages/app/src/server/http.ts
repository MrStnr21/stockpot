// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

/*
 * HTTP conventions for API routes: every route declares its access with `route.public`,
 * `route.authorized` or `route.session`, every error is JSON (`{ error: { code, message, issues? } }`), and request
 * bodies are read through `readJson`, which caps their size and validates them with Valibot.
 */
import type { APIContext } from 'astro'
import * as v from 'valibot'

import { isAllowed, type Access, type Owner } from './policy'

export interface ErrorDetails {
	/** A stable, machine-readable reason, such as `unauthorized`. */
	readonly code: string
	readonly message: string
	/** One line per invalid field, for a body that failed validation. */
	readonly issues?: string[]
}

export interface ErrorBody {
	readonly error: ErrorDetails
}

export function jsonError(status: number, error: ErrorDetails): Response {
	const body: ErrorBody = { error }

	return Response.json(body, { status })
}

/** Thrown inside a route to answer with a JSON error; the route wrapper turns it into the response. */
export class HttpError extends Error {
	public override readonly name = 'HttpError'
	public readonly status: number
	public readonly details: ErrorDetails

	public constructor(status: number, details: ErrorDetails) {
		super(details.message)
		this.status = status
		this.details = details
	}

	public toResponse(): Response {
		return jsonError(this.status, this.details)
	}
}

/**
 * What the wrappers need from Astro's context; specs pass just these. `locals` is partial because
 * nothing guarantees the middleware ran: a missing owner counts as nobody.
 */
export interface RouteContext {
	readonly request: Request
	readonly locals: Partial<App.Locals>
	readonly isPrerendered?: boolean
}

type Reply = Response | Promise<Response>

type Route<TContext> = (context: TContext) => Promise<Response>

const unauthorized = { code: 'unauthorized', message: 'Sign in to do this.' }

const sessionRequired = {
	code: 'session_required',
	message: 'Sign in on the web to do this; a device token cannot.',
}

// Handlers made by `route`, so the route check can tell a declared route from a bare one.
const declaredRoutes = new Set<unknown>()

function declare<TContext extends RouteContext>(
	access: Access,
	handler: (context: TContext, owner: Owner | null) => Reply,
): Route<TContext> {
	async function declared(context: TContext) {
		const owner = context.locals.owner ?? null

		// A prerendered response would be served as a file to anyone, signed in or not.
		if (access === 'authorized' && context.isPrerendered === true) {
			throw new Error(
				'route.authorized cannot be prerendered: remove `export const prerender = true` from the route',
			)
		}

		if (!isAllowed(access, owner)) {
			// Signed in, but with a device token on a route that takes a session only.
			return isAllowed('authorized', owner)
				? jsonError(403, sessionRequired)
				: jsonError(401, unauthorized)
		}

		try {
			return await handler(context, owner)
		} catch (error) {
			// Anything else propagates, so Astro logs it with its stack and answers 500.
			if (error instanceof HttpError) {
				return error.toResponse()
			}

			throw error
		}
	}

	declaredRoutes.add(declared)

	return declared
}

/** A handler that receives the owner `declare` has let through. */
function withOwner<TContext>(handler: (context: TContext, owner: Owner) => Reply) {
	return async (context: TContext, owner: Owner | null) => {
		// `declare` has answered 401 already; this narrows the type for the handler.
		if (owner === null) {
			throw new HttpError(401, unauthorized)
		}

		return handler(context, owner)
	}
}

export const route = {
	/** A route anyone may call, signed in or not. */
	public<TContext extends RouteContext = APIContext>(
		handler: (context: TContext) => Reply,
	): Route<TContext> {
		return declare('public', handler)
	},
	/** A route for the signed-in owner; anyone else gets 401 before the handler runs. */
	authorized<TContext extends RouteContext = APIContext>(
		handler: (context: TContext, owner: Owner) => Reply,
	): Route<TContext> {
		return declare<TContext>('authorized', withOwner(handler))
	},
	/**
	 * A route for the owner signed in on the web, such as managing devices: a device token gets 403
	 * and anyone else 401 before the handler runs.
	 */
	session<TContext extends RouteContext = APIContext>(
		handler: (context: TContext, owner: Owner) => Reply,
	): Route<TContext> {
		return declare<TContext>('session', withOwner(handler))
	},
}

const httpMethods = ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS', 'ALL'] as const

type HttpMethod = (typeof httpMethods)[number]

const handler = v.optional(v.unknown())

/** The exports of an endpoint module that Astro serves, one per method; anything else is dropped. */
export const routeModuleSchema = v.object({
	GET: handler,
	HEAD: handler,
	POST: handler,
	PUT: handler,
	PATCH: handler,
	DELETE: handler,
	OPTIONS: handler,
	ALL: handler,
})

export type RouteModule = v.InferOutput<typeof routeModuleSchema>

/** The HTTP methods a route module exports without a `route` declaration. */
export function undeclaredHandlers(module: RouteModule): HttpMethod[] {
	return httpMethods.filter(
		(method) => module[method] !== undefined && !declaredRoutes.has(module[method]),
	)
}

/* A note with its context is a few kilobytes; 64 KiB leaves room without letting a client make the
 * server buffer much. The Node adapter's 1 MiB `bodySizeLimit` is the backstop for everything else. */
export const defaultBodyLimit = 64 * 1024

function tooLarge(maxBytes: number) {
	return new HttpError(413, {
		code: 'body_too_large',
		message: `The body is larger than ${maxBytes} bytes.`,
	})
}

/** The body as text, read no further than `maxBytes`, whatever `Content-Length` claimed. */
async function readCapped(request: Request, maxBytes: number) {
	const decoder = new TextDecoder()
	let size = 0
	let text = ''

	if (request.body !== null) {
		for await (const chunk of request.body) {
			size += chunk.byteLength

			if (size > maxBytes) {
				throw tooLarge(maxBytes)
			}

			text += decoder.decode(chunk, { stream: true })
		}
	}

	return text + decoder.decode()
}

function describeIssue(issue: v.BaseIssue<unknown>) {
	return `${v.getDotPath(issue) ?? 'body'}: ${issue.message}`
}

/** The media type, compared without case and without parameters such as `charset`. */
function hasMediaType(request: Request, expected: string) {
	const [mediaType = ''] = (request.headers.get('content-type') ?? '').split(';')

	return mediaType.trim().toLowerCase() === expected
}

function isJsonBody(request: Request) {
	return hasMediaType(request, 'application/json')
}

/**
 * Reads a form post as an HTML form sends it (`application/x-www-form-urlencoded`) and validates its
 * fields, for a page to show what is wrong. A body of another type, or one past `maxBytes`, reads as
 * an empty form, which fails any schema with a required field.
 */
export async function readForm<TSchema extends v.GenericSchema>(
	request: Request,
	schema: TSchema,
	maxBytes = defaultBodyLimit,
): Promise<v.SafeParseResult<TSchema>> {
	const isForm = hasMediaType(request, 'application/x-www-form-urlencoded')
	const text = isForm ? await readCapped(request, maxBytes).catch(() => '') : ''

	return v.safeParse(schema, Object.fromEntries(new URLSearchParams(text)))
}

/** Reads JSON as text for callers that handle their own parse errors. */
export async function readText(request: Request, maxBytes = defaultBodyLimit): Promise<string> {
	if (!isJsonBody(request)) {
		throw new HttpError(415, {
			code: 'unsupported_media_type',
			message: 'Send the body as application/json.',
		})
	}

	if (Number(request.headers.get('content-length') ?? 0) > maxBytes) {
		throw tooLarge(maxBytes)
	}

	return readCapped(request, maxBytes)
}

/**
 * Reads a JSON body: 415 unless it is sent as JSON, 413 past `maxBytes`, 400 when it is not JSON or
 * does not match the schema, with one issue per field.
 */
export async function readJson<TSchema extends v.GenericSchema>(
	request: Request,
	schema: TSchema,
	maxBytes = defaultBodyLimit,
): Promise<v.InferOutput<TSchema>> {
	const text = await readText(request, maxBytes)
	const parsed = v.safeParse(v.pipe(v.string(), v.parseJson()), text)

	if (!parsed.success) {
		throw new HttpError(400, { code: 'invalid_json', message: 'The body is not valid JSON.' })
	}

	const result = v.safeParse(schema, parsed.output)

	if (!result.success) {
		throw new HttpError(400, {
			code: 'invalid_body',
			message: 'The body does not match what this route accepts.',
			issues: result.issues.map(describeIssue),
		})
	}

	return result.output
}
