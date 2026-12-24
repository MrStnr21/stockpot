// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { cutText } from '#/lib/text'
import type { Db } from '#/server/db/client'

import type { SuggestHistoryMatch } from '../shared/types'
import { stepKey, type MenuStep, type Mode, type ShortcutCapture } from './shortcut-protocol'
import type { CategorySuggestion, Suggester, SuggestRequest } from './suggest'

interface Category {
	readonly id: number
	readonly name: string
}

type History = Pick<SuggestHistoryMatch, 'categoryId' | 'state' | 'note'> & {
	readonly lastCard: { readonly noteId: number | null } | null
}

interface MenuAnswer {
	readonly v: 1
	readonly kind: 'menu'
	readonly prompt: string
	readonly items: string[]
	readonly steps: Record<string, string>
}

type MenuItem = readonly [label: string, step: string]

interface DoneAnswer {
	readonly v: 1
	readonly kind: 'done'
	readonly title: string
	readonly body: string
	readonly open?: string
}

/** The first suggestion uses the existing private path, even if the owner ends up saving publicly. */
export async function suggestShortcut(
	db: Db,
	suggester: Suggester,
	{
		capture,
		history,
		language,
	}: {
		readonly capture: ShortcutCapture
		readonly history: SuggestRequest['history']
		readonly language: SuggestRequest['language']
	},
): Promise<CategorySuggestion | null> {
	// On a link-only capture the URL is also the note text and could become the normalized term.
	if (/https?:/iu.test(capture.text.normalize('NFKC'))) {
		return null
	}

	try {
		return await suggester.suggest(db, {
			note: { text: capture.text, context: null, url: null, isPrivate: true },
			history,
			language,
		})
	} catch {
		return null
	}
}

function termLabel({ text }: ShortcutCapture) {
	return text.length > 40 ? `${cutText(text, 40)}…` : text
}

function menuAnswer(
	prompt: string,
	choices: readonly MenuItem[],
	actions: readonly MenuItem[] = [],
): MenuAnswer {
	const steps = new Map<string, string>()

	function addItem([choice, step]: MenuItem) {
		let label = choice
		let suffix = 2

		while (steps.has(stepKey(label))) {
			label = `${choice} (${suffix})`
			suffix += 1
		}

		steps.set(stepKey(label), step)

		return label
	}

	const actionLabels = actions.map((item) => addItem(item))
	const items = choices.map((item) => addItem(item))

	return {
		v: 1,
		kind: 'menu',
		prompt,
		items: [...items, ...actionLabels],
		steps: Object.fromEntries(steps),
	}
}

function rankedCategories(categories: readonly Category[], ids: readonly number[]) {
	const byId = new Map(categories.map((category) => [category.id, category]))

	return [...new Set([...ids, ...byId.keys()])]
		.flatMap((id) => {
			const category = byId.get(id)

			return category === undefined ? [] : [category]
		})
		.slice(0, 3)
}

const categoryPrompt = {
	save: (term: string) => `Save “${term}” as`,
	research: (term: string) => `Research “${term}” now as`,
	private: (term: string) => `Save “${term}” privately as\nOnly the term goes to the engine`,
}

function categoryMenu(
	capture: ShortcutCapture,
	categories: readonly Category[],
	{ mode, all = false }: { readonly mode: Mode; readonly all?: boolean },
): MenuAnswer {
	const choices = categories.map(({ id, name }): MenuItem => [name, `save:${mode}:${id}`])
	const actions: MenuItem[] = all ? [] : [['All categories…', `all:${mode}`]]

	if (!all && mode === 'save') {
		const ids = categories.map(({ id }) => id).join('.')
		actions.push(['Research now…', `menu:research:${ids}`], ['Private…', `menu:private:${ids}`])
	}

	return menuAnswer(categoryPrompt[mode](termLabel(capture)), choices, actions)
}

function done(title: string, body: string): DoneAnswer {
	return { v: 1, kind: 'done', title, body }
}

const onClipboard = 'The text is on your clipboard.'

const noCategories = done('Not saved', `Add a category in Settings. ${onClipboard}`)

export const shortcutTooLong = done(
	'Not saved',
	'Too long for one note. The text is on your clipboard; paste a shorter selection.',
)

export const staleShortcutStep = done(
	'Not saved',
	'Your categories changed. The text is on your clipboard; run the Shortcut again.',
)

export function shortcutCategories(
	capture: ShortcutCapture,
	categories: readonly Category[],
	step: MenuStep,
): MenuAnswer | DoneAnswer {
	if (step.kind === 'all') {
		return categories.length === 0
			? noCategories
			: categoryMenu(capture, categories, { mode: step.mode, all: true })
	}

	if (step.ids.some((id) => !categories.some((category) => category.id === id))) {
		return staleShortcutStep
	}

	return categoryMenu(capture, rankedCategories(categories, step.ids), { mode: step.mode })
}

interface FirstMenu {
	readonly capture: ShortcutCapture
	readonly categories: readonly Category[]
	readonly suggestion: CategorySuggestion | null
	readonly history: readonly History[]
	readonly shownAt: (noteId: number) => Date | null
}

const shownDate = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' })

function seenMenu({
	match,
	category,
	term,
	date,
	different,
}: {
	readonly match: History
	readonly category: Category
	readonly term: string
	readonly date: Date | null
	readonly different: string
}) {
	const read = date === null ? '' : ` · read ${shownDate.format(date)}`
	const actions: MenuItem[] = [['Save as repeat', `repeat:${category.id}`]]
	const cardNoteId = match.lastCard?.noteId

	if (cardNoteId !== null && cardNoteId !== undefined) {
		actions.push(['Open card', `open:${cardNoteId}`])
	}

	actions.push(['Different meaning…', different])

	return menuAnswer(`Already seen: ${term}\n${category.name}${read}`, actions)
}

export function firstShortcutMenu({
	capture,
	categories,
	suggestion,
	history,
	shownAt,
}: FirstMenu): MenuAnswer | DoneAnswer {
	if (categories.length === 0) {
		return noCategories
	}

	const usable = suggestion?.pending === false && suggestion.source !== 'none' ? suggestion : null
	const byId = new Map(categories.map((category) => [category.id, category]))
	const ranked = rankedCategories(categories, usable?.categories ?? [])
	const saved = history.find(({ state }) => state === 'saved')

	// The web capture shows a merge target ahead of senses or a previously read card.
	if (saved !== undefined) {
		const ids = saved.categoryId === null ? [] : [saved.categoryId]

		return categoryMenu(
			capture,
			rankedCategories(categories, [...ids, ...ranked.map(({ id }) => id)]),
			{ mode: 'save' },
		)
	}

	const term = termLabel(capture)
	const different = `menu:save:${ranked.map(({ id }) => id).join('.')}`

	const senses = (usable?.senses ?? []).flatMap(({ sense, categoryId }): MenuItem[] => {
		const category = byId.get(categoryId)

		return category === undefined
			? []
			: [[`${sense} (${category.name})`, `save:save:${categoryId}`]]
	})

	if (senses.length >= 2) {
		return menuAnswer(`Which “${term}”?\nEach meaning gets its own card`, senses, [
			['None of these…', different],
		])
	}

	const seen = history.find(({ state }) => state === 'seen' || state === 'known')
	const seenCategory = byId.get(seen?.categoryId ?? 0) ?? ranked.at(0)

	if (seen !== undefined && seenCategory !== undefined) {
		const date = seen.note === null ? null : shownAt(seen.note.id)

		return seenMenu({ match: seen, category: seenCategory, term, date, different })
	}

	return categoryMenu(capture, ranked, { mode: 'save' })
}

type SaveOutcome =
	'saved' | 'repeat' | 'deeper' | 'private' | 'merged' | 'researching' | 'research-unavailable'

export function shortcutSaved(
	capture: ShortcutCapture,
	category: string,
	outcome: SaveOutcome,
): DoneAnswer {
	const term = termLabel(capture)
	const saved = `Saved: ${term}`

	const banners: Record<SaveOutcome, readonly [title: string, body: string]> = {
		saved: [saved, `${category} · in tomorrow’s digest`],
		repeat: [`Saved as a repeat: ${term}`, 'First in tomorrow’s digest'],
		deeper: [`Saved as a repeat: ${term}`, 'Level 2 tonight, first in tomorrow’s digest'],
		private: [`Saved privately: ${term}`, 'Only the term goes to the engine'],
		merged: [saved, 'Added to the note you saved earlier'],
		researching: [`Researching ${term}`, 'You’ll get a notification when the card is ready'],
		'research-unavailable': [saved, 'Research could not start. The note is saved.'],
	}

	const [title, body] = banners[outcome]
	const kept = capture.truncated ? '\nKept the first 5,000 characters' : ''

	return done(title, body + kept)
}

export function shortcutOpened(capture: ShortcutCapture, url: string): DoneAnswer {
	return { ...done(`Opening card: ${termLabel(capture)}`, ''), open: url }
}
