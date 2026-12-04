// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { exportInstanceData } from '#/instance-data'
import { jsonError, route, type RouteContext } from '#/server/http'

function headers(exportedAt: string) {
	return {
		'content-type': 'application/json; charset=utf-8',
		'content-disposition': `attachment; filename="stockpot-export-${exportedAt.split('T')[0]}.json"`,
		'cache-control': 'no-store',
	}
}

export const GET = route.session<RouteContext>(async ({ request }) => {
	const result = await exportInstanceData(request.signal)

	if (result.status === 'ready') {
		const { body, exportedAt } = result.download

		return new Response(body, { headers: headers(exportedAt) })
	}

	return result.status === 'running'
		? jsonError(409, { code: 'export_running', message: 'A data export is already running.' })
		: jsonError(503, { code: 'export_failed', message: 'Could not prepare a data export.' })
})

// Astro falls back to GET for HEAD and discards its body without cancelling the stream.
export const HEAD = route.session<RouteContext>(
	() => new Response(null, { headers: headers(new Date().toISOString()) }),
)
