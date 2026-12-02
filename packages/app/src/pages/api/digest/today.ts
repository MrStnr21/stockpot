// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { instanceToday } from '#/instance-digest'
import { pickLocale } from '#/lib/i18n'
import { route, type RouteContext } from '#/server/http'

export const GET = route.authorized<RouteContext>(async ({ request }) => {
	const locale = pickLocale(request.headers.get('accept-language'))

	return Response.json(await instanceToday(locale), { headers: { 'cache-control': 'no-store' } })
})
