// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import type { FormatId } from '#/lib/format-ids'

import type { Db } from './client'
import { categories } from './schema/notes'

// Kept in sync with the built-in categories migration by the setup spec.
export const builtIns = [
	{ name: 'English', format: 'vocabulary', icon: 'english', color: 'english' },
	{ name: 'AI', format: 'comparison', icon: 'ai', color: 'ai' },
	{ name: 'Technology', format: 'technology', icon: 'tech', color: 'tech' },
	{ name: 'Concept', format: 'concept', icon: 'concept', color: 'concept' },
	{ name: 'Idea', format: 'report', icon: 'idea', color: 'idea' },
	{ name: 'Other', format: 'brief', icon: 'other', color: 'other' },
] as const satisfies readonly { readonly format: FormatId; readonly [field: string]: string }[]

export function seedBuiltInCategories(db: Pick<Db, 'select' | 'insert'>): void {
	if (db.select({ id: categories.id }).from(categories).limit(1).get() === undefined) {
		db.insert(categories)
			.values(
				builtIns.map(({ name, format, icon, color }, position) => ({
					name,
					format,
					icon,
					color,
					position,
					instructions: '',
				})),
			)
			.run()
	}
}
