// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

interface SecurityOptions {
	readonly publicOrigin: string
	readonly isPrivate: boolean
}

const defaults = {
	'x-content-type-options': 'nosniff',
	'x-frame-options': 'DENY',
	'referrer-policy': 'same-origin',
	'cross-origin-opener-policy': 'same-origin',
	'permissions-policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
}

function setMissing(headers: Headers, values: [string, string][]) {
	for (const [name, value] of values) {
		if (!headers.has(name)) {
			headers.set(name, value)
		}
	}
}

export function withSecurityHeaders(
	response: Response,
	{ publicOrigin, isPrivate }: SecurityOptions,
): Response {
	const values = Object.entries(defaults)

	if (new URL(publicOrigin).protocol === 'https:') {
		values.push(['strict-transport-security', 'max-age=31536000'])
	}

	const mediaType = response.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase()

	// Astro owns the HTML policy and leaves it off in dev so Vite can load.
	if (mediaType !== 'text/html') {
		values.push(['content-security-policy', "default-src 'none'; frame-ancestors 'none'"])
	}

	if (isPrivate) {
		values.push(['cache-control', 'private'])
	}

	try {
		setMissing(response.headers, values)

		return response
	} catch (error) {
		if (!(error instanceof TypeError)) {
			throw error
		}

		// Redirects and fetch responses can have immutable headers.
		const writable = new Response(response.body, response)

		setMissing(writable.headers, values)

		return writable
	}
}
