// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { instanceDigestOpened } from '#/instance-digest'
import { HttpError, route } from '#/server/http'

import { readId, type DigestContext } from '../_request'

export const POST = route.authorized<DigestContext>(async ({ params }) => {
	if (!(await instanceDigestOpened(readId(params, 'digestId')))) {
		throw new HttpError(404, { code: 'not_found', message: 'There is no such digest.' })
	}

	return new Response(null, { status: 204 })
})
