// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import * as v from 'valibot'

import { noteIdSchema } from '#/features/notes/server'
import { HttpError, type RouteContext } from '#/server/http'

export interface DigestContext extends RouteContext {
	readonly params: Readonly<Record<string, string | undefined>>
}

export function readId(params: DigestContext['params'], field: 'digestId' | 'noteId'): number {
	const parsed = v.safeParse(noteIdSchema, params[field])

	if (!parsed.success) {
		throw new HttpError(400, {
			code: 'invalid_id',
			message: 'A digest or note id is a positive integer.',
		})
	}

	return parsed.output
}
