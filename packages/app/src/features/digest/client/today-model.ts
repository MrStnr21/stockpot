// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { t, type Locale } from '#/lib/i18n'
import type { Messages } from '#/lib/i18n/en'
import { pluralForm } from '#/lib/i18n/plural'

import {
	todayActions,
	type TodayAction,
	type TodayCard,
	type TodayItem,
	type TodayReason,
	type TodayView,
} from '../shared/today'

export type TodayChange = TodayAction | 'undo'

export interface TodayProgress {
	readonly total: number
	readonly read: number
	readonly open: number
	readonly openMinutes: number
	readonly totalMinutes: number
	readonly allRead: boolean
	readonly fraction: number
}

export interface TodayState {
	readonly view: TodayView
	readonly progress: TodayProgress
	readonly openItems: readonly TodayItem[]
	readonly doneItems: readonly DoneRow[]
	readonly offline: boolean
	readonly addingMore: boolean
	readonly toast: { readonly kind: keyof Messages['today']['toasts'] } | null
	readonly openTrayId: number | null
}

export function progressOf(items: TodayView['items']): TodayProgress {
	let read = 0
	let openMinutes = 0
	let totalMinutes = 0

	for (const { action, card } of items) {
		totalMinutes += card.minutes

		if (action === null) {
			openMinutes += card.minutes
		} else {
			read += 1
		}
	}

	const total = items.length
	const open = total - read

	return {
		total,
		read,
		open,
		openMinutes,
		totalMinutes,
		allRead: total > 0 && open === 0,
		fraction: total === 0 ? 0 : read / total,
	}
}

interface ProgressLabels {
	readonly read: string
	readonly count: string
	readonly time: string
}

export function labels(progress: TodayProgress, locale: Locale): ProgressLabels {
	const strings = t(locale).today
	const { total, read, openMinutes, totalMinutes, allRead } = progress

	function counts(text: string) {
		return text.replace('{read}', `${read}`).replace('{total}', `${total}`)
	}

	const minutes = allRead ? totalMinutes : openMinutes
	const remaining = read === 0 ? strings.progressStart : strings.progressLeft

	return {
		read: counts(strings.progressRead),
		count: counts(strings.progressCount),
		time: (allRead ? strings.progressDone : remaining).replace('{minutes}', `${minutes}`),
	}
}

/** Why the card is here; a repeat names its level only when the card has levels to go through. */
export function reasonLabel(
	{ reason, canGoDeeper }: { reason: TodayReason; canGoDeeper: boolean },
	locale: Locale,
	timeZone: string,
): string {
	const strings = t(locale).today

	if (reason.kind === 'repeat') {
		return canGoDeeper
			? strings.reasonRepeatLevel.replace('{level}', `${reason.level}`)
			: strings.reasonRepeat
	}

	if (reason.kind === 'leaves') {
		const weekday = new Intl.DateTimeFormat(locale, { weekday: 'long', timeZone }).format(
			new Date(reason.at),
		)

		return strings.reasonLeaves.replace('{weekday}', weekday)
	}

	return strings.reasonResearchNow
}

export type DoneRow = TodayItem & { readonly action: TodayAction }

export function doneRows(
	items: TodayView['items'],
	actedOrder: readonly number[] = [],
): readonly DoneRow[] {
	const order = new Map(actedOrder.map((noteId, index) => [noteId, index]))

	return items
		.flatMap((item) => (item.action === null ? [] : [{ ...item, action: item.action }]))
		.toSorted(
			(a, b) =>
				(order.get(a.card.noteId) ?? -1) - (order.get(b.card.noteId) ?? -1) ||
				a.position - b.position,
		)
}

export function doneLabel(item: DoneRow, locale: Locale): string {
	const strings = t(locale).today

	return item.action === 'deeper' && item.deeperLevel !== null
		? strings.doneLevel.replace('{level}', `${item.deeperLevel}`)
		: strings.done[item.action]
}

/** The actions a card offers, in order. Deeper is a word's alone. */
export function cardActions(card: Pick<TodayCard, 'canGoDeeper'>): readonly TodayAction[] {
	return todayActions.filter((action) => action !== 'deeper' || card.canGoDeeper)
}

/** Merge one item, or remove it if the server reports it missing. */
export function replaceItem(view: TodayView, noteId: number, item: TodayItem | null): TodayView {
	const remaining = view.items.filter(({ card }) => card.noteId !== noteId)

	return {
		...view,
		items:
			item === null ? remaining : [...remaining, item].toSorted((a, b) => a.position - b.position),
	}
}

export function applyOptimistic(view: TodayView, noteId: number, change: TodayChange): TodayView {
	const item = view.items.find(({ card }) => card.noteId === noteId)

	if (item === undefined) {
		return view
	}

	const action = change === 'undo' ? null : change

	return replaceItem(view, noteId, {
		...item,
		action,
		actedBy: action === null ? null : 'today',
		deeperLevel: null,
	})
}

interface AllReadSummary {
	readonly cards: string
	readonly deeper: string | null
	readonly tomorrow: string | null
}

export function allReadSummary(view: TodayView, locale: Locale): AllReadSummary | null {
	if (!progressOf(view.items).allRead) {
		return null
	}

	const strings = t(locale).today
	const count = view.items.length
	const { tomorrow } = view
	const list = new Intl.ListFormat(locale)

	const deeper = view.items
		.filter(({ action, deeperLevel }) => action === 'deeper' && deeperLevel !== null)
		.map(({ card }) => card.title)

	return {
		cards: pluralForm(locale, count, strings.allReadCards).replace('{count}', `${count}`),
		deeper:
			deeper.length === 0
				? null
				: pluralForm(locale, deeper.length, strings.allReadDeeper).replace('{terms}', () =>
						list.format(deeper),
					),
		tomorrow:
			tomorrow.count === 0
				? null
				: (tomorrow.terms.length === 0 ? strings.tomorrowTitle : strings.tomorrowWithTerms)
						.replace('{count}', `${tomorrow.count}`)
						.replace('{terms}', () => list.format(tomorrow.terms)),
	}
}

export interface PendingChange {
	readonly digestId: number
	readonly item: TodayItem
	readonly change: TodayChange
}

export function applyPending(
	base: TodayView,
	pending: ReadonlyMap<number, PendingChange>,
): TodayView {
	let view = base

	for (const [noteId, { digestId, item, change }] of pending) {
		if (view.digest?.id === digestId) {
			if (!view.items.some(({ card }) => card.noteId === noteId)) {
				view = replaceItem(view, noteId, item)
			}

			view = applyOptimistic(view, noteId, change)
		}
	}

	return view
}

export interface ViewChanges {
	readonly digestId: number | undefined
	readonly changes: Map<number, TodayItem | null>
}

export function trackViewRead(digestId: number | undefined): ViewChanges {
	return { digestId, changes: new Map() }
}

export function markViewOpened(view: TodayView, digestId: number): TodayView {
	return view.digest?.id === digestId
		? { ...view, digest: { ...view.digest, isOpened: true } }
		: view
}

export function reconcileView(base: TodayView, read: TodayView, request: ViewChanges): TodayView {
	let view = read

	if (base.digest?.isOpened === true) {
		view = markViewOpened(view, base.digest.id)
	}

	// A view read overlapping an action may have started before that action settled.
	if (view.digest?.id === request.digestId) {
		for (const [noteId, item] of request.changes) {
			view = replaceItem(view, noteId, item)
		}
	}

	return view
}
