// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

/*
 * The card formats a category can point to (docs/engines.md, "Formats"). The ids live here so that the
 * categories feature can check them; the research feature maps each one to its schemas. Ids are stored
 * with each category, so renaming one needs a migration.
 */

export const formatIds = [
	'vocabulary',
	'technology',
	'comparison',
	'concept',
	'report',
	'brief',
] as const

export type FormatId = (typeof formatIds)[number]

export const formatHints: Record<FormatId, string> = {
	vocabulary: 'a word or phrase to learn, with its meaning and usage',
	technology: 'a tool, library, protocol or standard',
	comparison: 'something best understood against its alternatives',
	concept: 'an existing idea or term from a field, explained',
	report: "the owner's own idea, researched and planned",
	brief: 'a short brief',
}

export function isFormatId(value: string): value is FormatId {
	return formatIds.some((id) => id === value)
}

/**
 * Whether the owner can ask for more levels of a card in this format. Only a word has them, Nuance
 * and Practice: the first card of every other format is the whole answer.
 */
export function hasDeeperLevels(format: string): boolean {
	return format === 'vocabulary'
}

/**
 * Whether a card in this format has to cite a page. A word's does not, at any level: an engine explains
 * ordinary usage from what it knows of the language, and its first card asks for a dictionary page only
 * for slang and new expressions. So an empty list there is no sign of doubt.
 */
export function needsSources(format: string): boolean {
	return format !== 'vocabulary'
}

/**
 * How a suggestion's prompt describes a category. Only the built-in Other takes what fits nowhere
 * else: a category the owner adds is a `brief` by default, and it has a subject of its own.
 */
export function categoryHint(name: string, format: string): string | null {
	if (name === 'Other' && format === 'brief') {
		return 'anything that fits no other category, or a term you do not recognize'
	}

	return isFormatId(format) ? formatHints[format] : null
}
