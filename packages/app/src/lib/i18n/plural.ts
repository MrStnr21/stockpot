// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import type { Locale } from './index'

/*
 * A string in the plural forms English and Russian use. Every catalog fills all four, so the locales
 * keep one key layout; English only ever picks `one` and `other`.
 */
export interface PluralForms {
	readonly one: string
	readonly few: string
	readonly many: string
	readonly other: string
}

/** The form of `forms` that `count` takes in `locale`; a rule the forms lack falls back to `other`. */
export function pluralForm(locale: Locale, count: number, forms: PluralForms): string {
	const rule = new Intl.PluralRules(locale).select(count)

	return rule === 'one' || rule === 'few' || rule === 'many' ? forms[rule] : forms.other
}
