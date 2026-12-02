// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import * as v from 'valibot'

import type { ActOutcome } from '#/features/digest/server/actions'
import { todayActionSchema } from '#/features/digest/shared/today'
import { instanceDigestAction, instanceDigestUndo } from '#/instance-digest'
import { pickLocale } from '#/lib/i18n'
import { HttpError, readJson, route } from '#/server/http'

import { readId, type DigestContext } from '../../_request'

const actionBody = v.strictObject({ action: todayActionSchema })

/* A tab loaded before the client named the action sends none: Undo has no expectation then. */
const undoAction = v.union([v.strictTuple([]), v.strictTuple([todayActionSchema])])

function respond(outcome: ActOutcome): Response {
	if (outcome.kind === 'ok') {
		return Response.json({ item: outcome.item }, { headers: { 'cache-control': 'no-store' } })
	}

	if (outcome.kind === 'missing') {
		throw new HttpError(404, { code: 'not_found', message: 'There is no such digest item.' })
	}

	throw new HttpError(409, {
		code: 'already_acted',
		message: 'The action conflicts with the current item or note state.',
	})
}

export const POST = route.authorized<DigestContext>(async ({ params, request }) => {
	const digestId = readId(params, 'digestId')
	const noteId = readId(params, 'noteId')
	const { action } = await readJson(request, actionBody)
	const locale = pickLocale(request.headers.get('accept-language'))

	return respond(await instanceDigestAction({ digestId, noteId, action }, locale))
})

export const DELETE = route.authorized<DigestContext>(async ({ params, request }) => {
	const digestId = readId(params, 'digestId')
	const noteId = readId(params, 'noteId')
	const action = v.safeParse(undoAction, new URL(request.url).searchParams.getAll('action'))

	if (!action.success) {
		throw new HttpError(400, { code: 'invalid_query', message: 'Use one valid action for Undo.' })
	}

	const [expected] = action.output
	const locale = pickLocale(request.headers.get('accept-language'))

	return respond(await instanceDigestUndo({ digestId, noteId, expected }, locale))
})
