// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import * as v from 'valibot'

import { eraseInstance } from '#/instance-data'
import { readJson, route, type RouteContext } from '#/server/http'
import type { ResolverContext } from '#/server/policy'

const eraseBody = v.strictObject({
	password: v.pipe(v.string(), v.minLength(1), v.maxLength(1000)),
})

export const POST = route.session<RouteContext & ResolverContext>(async (context) => {
	const { password } = await readJson(context.request, eraseBody)

	return eraseInstance(context, password)
})
