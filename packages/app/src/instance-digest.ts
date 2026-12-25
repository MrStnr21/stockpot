// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { and, eq, isNull } from 'drizzle-orm'

import {
	actOnItem,
	undoItem,
	type ActOutcome,
	type NoteEffects,
} from '#/features/digest/server/actions'
import { extendDigest } from '#/features/digest/server/extend'
import { markOpened } from '#/features/digest/server/opened'
import { readToday, readTodayItem, type TodayDependencies } from '#/features/digest/server/today'
import type { TodayAction, TodayView } from '#/features/digest/shared/today'
import { changeNote, deleteNote } from '#/features/notes/server'
import { readCardView } from '#/features/research/server/card-view'
import { researchedNowNoteIds } from '#/features/research/server/pending'
import { headingText } from '#/features/research/shared/block-headings'
import { readDigestLimit, readDigestTime, readTimeZone } from '#/features/settings/server'
import { t, type Locale } from '#/lib/i18n'
import type { Db } from '#/server/db/client'
import { instanceDb } from '#/server/db/instance'
import { notes, type NoteStatus } from '#/server/db/schema/notes'
import { HttpError } from '#/server/http'

import { instanceDeeper } from './instance'

const noProgress = { get: () => null }

function todayDependencies(db: Db, now: Date, locale: Locale): TodayDependencies {
	const strings = t(locale).card
	let researchedNow: ReadonlySet<number> | undefined

	return {
		db,
		researchedNow: () => (researchedNow ??= researchedNowNoteIds(db)),
		cardOf(noteId) {
			const view = readCardView(db, noProgress, { noteId, now })

			if (view?.levels[0].card === undefined || view.levels[0].card === null) {
				return null
			}

			const { blocks, isDraft, isUncertain } = view.levels[0].card
			const text = blocks?.find((block) => block.kind === 'text')
			const examples = blocks?.find((block) => block.kind === 'examples')
			const uncertainFlag = isUncertain ? 'unsure' : null
			const { note, category, readingMinutes, sense } = view

			return {
				noteId,
				title: note.text,
				isPrivate: note.isPrivate,
				category:
					category === null
						? null
						: { name: category.name, color: category.color, icon: category.icon },
				flag: isDraft ? 'draft' : uncertainFlag,
				minutes: readingMinutes ?? 1,
				sense,
				canGoDeeper: view.levelSet === 'word',
				block:
					text === undefined
						? null
						: {
								heading: headingText(strings, text.heading),
								text: text.paragraphs.join('\n\n'),
								example: examples?.items[0]?.text ?? null,
							},
			}
		},
	}
}

function digestSettings(db: Db) {
	return { timeZone: readTimeZone(db), digestTime: readDigestTime(db), limit: readDigestLimit(db) }
}

function missingNote(): HttpError {
	return new HttpError(404, { code: 'not_found', message: 'There is no such note.' })
}

function liveStatus(db: Db, noteId: number): NoteStatus {
	const note = db
		.select({ status: notes.status })
		.from(notes)
		.where(and(eq(notes.id, noteId), isNull(notes.deletedAt)))
		.get()

	if (note === undefined) {
		throw missingNote()
	}

	return note.status
}

function noteEffects(db: Db): NoteEffects {
	return {
		async apply(noteId, action) {
			if (action === 'deeper') {
				const { outcome, depth } = await instanceDeeper(noteId, { now: false })

				if (outcome === 'not_found') {
					throw missingNote()
				}

				if (outcome === 'no_card') {
					throw new HttpError(409, {
						code: 'no_card',
						message: 'The note has no card to go deeper from yet.',
					})
				}

				// An older page may still offer it. Refused, so the unread card stays in the digest.
				if (depth === null) {
					throw new HttpError(409, {
						code: 'one_level',
						message: 'This card is one whole answer: there is no deeper level to ask for.',
					})
				}

				return { deeperLevel: outcome === 'deepest' ? null : depth }
			}

			if (action === 'understood' && liveStatus(db, noteId) !== 'read') {
				changeNote(db, noteId, { status: 'read' })
			} else if (action === 'kept') {
				changeNote(db, noteId, { kept: true })
			} else if (action === 'dismissed') {
				deleteNote(db, noteId)
			}

			return { deeperLevel: null }
		},
		async reverse(noteId, action) {
			if (action === 'understood' && liveStatus(db, noteId) === 'read') {
				changeNote(db, noteId, { status: 'ready' })
			} else if (action === 'kept') {
				changeNote(db, noteId, { kept: false })
			} else if (action === 'dismissed') {
				changeNote(db, noteId, { deleted: false })
			}
		},
	}
}

function actionDependencies(db: Db, now: Date, locale: Locale) {
	const today = todayDependencies(db, now, locale)
	const timeZone = readTimeZone(db)

	return {
		db,
		effects: noteEffects(db),
		readItem: (digestId: number, noteId: number) =>
			readTodayItem(today, { digestId, noteId, timeZone }),
	}
}

export async function instanceToday(locale: Locale): Promise<TodayView> {
	const db = await instanceDb()
	const now = new Date()

	return readToday(todayDependencies(db, now, locale), { now, ...digestSettings(db) })
}

export async function instanceDigestAction(
	input: { digestId: number; noteId: number; action: TodayAction },
	locale: Locale = 'en',
): Promise<ActOutcome> {
	const db = await instanceDb()
	const now = new Date()

	return actOnItem(actionDependencies(db, now, locale), { ...input, now })
}

export async function instanceDigestUndo(
	input: { digestId: number; noteId: number; expected?: TodayAction },
	locale: Locale = 'en',
): Promise<ActOutcome> {
	const db = await instanceDb()
	const now = new Date()

	return undoItem(actionDependencies(db, now, locale), input)
}

export async function instanceDigestOpened(digestId: number): Promise<boolean> {
	return markOpened(await instanceDb(), digestId, new Date())
}

export async function instanceDigestMore(
	digestId: number,
	locale: Locale = 'en',
): Promise<TodayView> {
	const db = await instanceDb()
	const now = new Date()
	const deps = todayDependencies(db, now, locale)
	const settings = digestSettings(db)

	extendDigest(db, { ...settings, digestId, now, researchedNow: deps.researchedNow() })

	return readToday(deps, { ...settings, now })
}
