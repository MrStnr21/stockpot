// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { $, file, serve } from 'bun'

interface HttpsProxy {
	readonly origin: string
	readonly stop: () => Promise<void>
}

/**
 * An HTTPS address for the server at `target`, as a reverse proxy on the LAN gives it. The certificate
 * is made for the run and signed by nobody, so open it with `ignoreHTTPSErrors`.
 */
export async function httpsProxy(target: string): Promise<HttpsProxy> {
	const created = await $`mktemp -d`.text()
	const directory = created.trim()
	const key = `${directory}/key.pem`
	const cert = `${directory}/cert.pem`

	await $`openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj /CN=127.0.0.1 -keyout ${key} -out ${cert}`.quiet()

	const tls = { key: await file(key).text(), cert: await file(cert).text() }

	await $`rm -rf ${directory}`

	const server = serve({
		hostname: '127.0.0.1',
		port: 0,
		tls,
		fetch: async (request) => {
			const { pathname, search } = new URL(request.url)

			return fetch(`${target}${pathname}${search}`, {
				method: request.method,
				headers: request.headers,
				body: request.body,
				redirect: 'manual',
				decompress: false,
			})
		},
	})

	return {
		origin: `https://127.0.0.1:${server.port}`,
		stop: async () => server.stop(true),
	}
}
