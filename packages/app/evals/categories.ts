// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { categoryHint } from '#/lib/format-ids'
import { builtIns } from '#/server/db/built-in-categories'

/**
 * The built-in categories as capture describes them to an engine, so the eval judges the prompt the
 * app sends. Only the ids differ: each is its format id, where the app sends the row's number.
 */
export const builtInCategories = builtIns.map(({ name, format }) => ({
	id: format,
	name,
	hint: categoryHint(name, format),
}))
