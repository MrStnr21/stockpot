// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { instanceDigestMore } from '#/instance-digest'
import { pickLocale } from '#/lib/i18n'
import { route } from '#/server/http'

import { readId, type DigestContext } from '../_request'

export const POST = route.authorized<DigestContext>(async ({ params, request }) => {
	const locale = pickLocale(request.headers.get('accept-language'))
	const view = await instanceDigestMore(readId(params, 'digestId'), locale)

	return Response.json(view, { headers: { 'cache-control': 'no-store' } })
})
