// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { eq } from 'drizzle-orm'
import * as v from 'valibot'

import {
	firstShortcutMenu,
	shortcutCategories,
	shortcutOpened,
	shortcutSaved,
	shortcutTooLong,
	staleShortcutStep,
	suggestShortcut,
} from '#/features/capture/server/shortcut'
import {
	maxShortcutInputLength,
	parseShortcutStep,
	shortcutCapture,
	type ShortcutCapture,
	type ShortcutStep,
} from '#/features/capture/server/shortcut-protocol'
import { findShortcutReplay } from '#/features/capture/server/shortcut-replay'
import { createNote, getNote } from '#/features/notes/server'
import { matchHistory } from '#/features/notes/server/history'
import { readSettings } from '#/features/settings/server'
import { instanceResearchNow, instanceSuggester } from '#/instance'
import { instanceRepeatSignal } from '#/instance-repeats'
import { config } from '#/server/config'
import type { Db } from '#/server/db/client'
import { instanceDb } from '#/server/db/instance'
import { categories, notes } from '#/server/db/schema/notes'
import { HttpError, readJson, route, type RouteContext } from '#/server/http'

const maxBodyBytes = 32 * 1024

const headers = { 'cache-control': 'no-store' }

const urlSchema = v.pipe(
	v.string('Send a URL or null.'),
	v.maxLength(2048, 'Use at most 2048 characters.'),
)

const stepSchema = v.pipe(
	v.nullable(v.string('Send a step or null.')),
	v.transform(parseShortcutStep),
	v.custom<ShortcutStep | null>((step) => step !== undefined, 'Send a valid Shortcut step.'),
)

const requestSchema = v.object(
	{
		v: v.literal(1, 'Use Shortcut protocol version 1.'),
		input: v.string('Send the captured text.'),
		url: v.nullable(urlSchema),
		step: stepSchema,
	},
	'Send a Shortcut capture object.',
)

function orderedCategories(db: Db) {
	// The Shortcut needs the owner's order and labels, without the category screen's note counts.
	return db
		.select({ id: categories.id, name: categories.name })
		.from(categories)
		.orderBy(categories.position, categories.id)
		.all()
}

async function initialMenu(db: Db, capture: ShortcutCapture) {
	const history = matchHistory(db, capture.text)
	const { cardLanguage } = readSettings(db)

	const suggestion = await suggestShortcut(db, await instanceSuggester(), {
		capture,
		history,
		language: cardLanguage,
	})

	return firstShortcutMenu({
		capture,
		categories: orderedCategories(db),
		suggestion,
		history,
		shownAt: (id) =>
			db.select({ date: notes.firstShownAt }).from(notes).where(eq(notes.id, id)).get()?.date ??
			null,
	})
}

type SaveStep = Extract<ShortcutStep, { kind: 'save' | 'repeat' }>

function saveCapture(db: Db, capture: ShortcutCapture, step: SaveStep) {
	const note = {
		text: capture.text,
		context: capture.context,
		url: capture.url,
		source: capture.source,
		categoryId: step.id,
		private: step.kind === 'save' && step.mode === 'private',
	}

	/* The category check, replay lookup and write use one SQLite lock. createNote runs
	 * synchronously in a nested transaction on this same connection. */
	return db.transaction(
		(tx) => {
			const category = tx
				.select({ name: categories.name })
				.from(categories)
				.where(eq(categories.id, step.id))
				.get()

			if (category === undefined) {
				return null
			}

			const replay = findShortcutReplay(tx, note)
			const result = replay === null ? createNote(db, note) : { note: replay, merged: true }

			return { ...result, category: category.name }
		},
		{ behavior: 'immediate' },
	)
}

async function researchShortcut(capture: ShortcutCapture, category: string, noteId: number) {
	try {
		const results = await instanceResearchNow([noteId])
		const outcome = results.at(0)?.outcome

		if (outcome === 'queued' || outcome === 'pending') {
			return shortcutSaved(capture, category, 'researching')
		}

		if (outcome === 'done') {
			return shortcutSaved(capture, category, 'merged')
		}

		if (outcome === 'not_found') {
			return staleShortcutStep
		}

		return shortcutSaved(capture, category, 'research-unavailable')
	} catch {
		return shortcutSaved(capture, category, 'research-unavailable')
	}
}

async function completeCapture(db: Db, capture: ShortcutCapture, step: SaveStep) {
	const saved = saveCapture(db, capture, step)

	if (saved === null) {
		return staleShortcutStep
	}

	const { note, merged, category } = saved

	// A repeat of a word goes one level deeper tonight; any other repeat gets a card of its own.
	const signal = merged ? null : await instanceRepeatSignal(note.id)
	const goesDeeper = signal?.outcome === 'queued' || signal?.outcome === 'pending'

	if (step.kind === 'save' && step.mode === 'research' && note.status !== 'archived') {
		return researchShortcut(capture, category, note.id)
	}

	if (merged) {
		return shortcutSaved(capture, category, 'merged')
	}

	if (step.kind === 'repeat') {
		return shortcutSaved(capture, category, goesDeeper ? 'deeper' : 'repeat')
	}

	return shortcutSaved(capture, category, step.mode === 'private' ? 'private' : 'saved')
}

async function shortcutAnswer(db: Db, capture: ShortcutCapture, step: ShortcutStep | null) {
	if (step === null) {
		return initialMenu(db, capture)
	}

	if (step.kind === 'menu' || step.kind === 'all') {
		return shortcutCategories(capture, orderedCategories(db), step)
	}

	if (step.kind === 'open') {
		return getNote(db, step.id) === undefined
			? staleShortcutStep
			: shortcutOpened(capture, new URL(`/notes/${step.id}`, config.publicOrigin).href)
	}

	return completeCapture(db, capture, step)
}

export const POST = route.authorized<RouteContext>(async ({ request }) => {
	const { input, url, step } = await readJson(request, requestSchema, maxBodyBytes)
	const capture = shortcutCapture(input, url)

	if (capture === null) {
		if (input.trim().length > maxShortcutInputLength) {
			return Response.json(shortcutTooLong, { headers })
		}

		throw new HttpError(400, {
			code: 'invalid_body',
			message: 'Send 1 to 12000 characters of text, or a web URL by itself.',
		})
	}

	try {
		const answer = await shortcutAnswer(await instanceDb(), capture, step)

		return Response.json(answer, { headers })
	} catch {
		// Middleware logs the error object. Server and driver errors can include request values.
		throw new Error('Shortcut capture failed.')
	}
})
