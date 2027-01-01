// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

/*
 * What a push carries, read by the service worker, in one of two formats:
 *
 * - Declarative Web Push (WebKit, `web_push: 8030`) for a browser that subscribed at the public origin.
 *   Safari 18.4 and later shows the notification and opens `navigate` without the worker; other
 *   browsers hand it to the worker's `push` handler, which shows the same.
 * - A path without the marker for a browser that uses the app at another address, or may do so. Safari
 *   takes only an absolute `navigate`, and the server does not know a trusted one, so every browser
 *   hands this format to the worker, which opens the path on its own origin.
 */
import * as v from 'valibot'

/** The magic number that marks a declarative push message, after RFC 8030. */
export const declarativePush = 8030

const url = v.pipe(v.string(), v.url())

const pagePath = v.pipe(v.string(), v.startsWith('/'))

const shown = {
	title: v.pipe(v.string(), v.nonEmpty()),
	body: v.string(),
	tag: v.string(),
	lang: v.string(),
}

const declarativeSchema = v.object({
	web_push: v.literal(declarativePush),
	notification: v.object({ ...shown, navigate: url }),
})

const workerSchema = v.object({
	notification: v.object({ ...shown, path: pagePath }),
})

export const pushPayloadSchema = v.union([declarativeSchema, workerSchema])

export type PushPayload = v.InferOutput<typeof pushPayloadSchema>

/** The parts of a message the payload shows; `path` is the page a tap opens. */
export interface PayloadMessage {
	readonly title: string
	readonly body: string
	readonly path: string
	readonly tag: string
}

/** The payload for a message in a locale, opening `path` at `origin`, or where the worker runs for `null`. */
export function pushPayload(
	{ title, body, path, tag }: PayloadMessage,
	{ origin, lang }: { origin: string | null; lang: string },
): PushPayload {
	if (origin === null) {
		return { notification: { title, body, path, tag, lang } }
	}

	return {
		web_push: declarativePush,
		notification: { title, body, navigate: new URL(path, origin).href, tag, lang },
	}
}
