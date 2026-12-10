// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import type { JsonSchema } from '@valibot/to-json-schema'
import { and, desc, eq, isNull, sql } from 'drizzle-orm'
import * as v from 'valibot'

import { isFormatId, type FormatId } from '#/lib/format-ids'
import type { Db } from '#/server/db/client'
import { explanations } from '#/server/db/schema/explanations'
import { categories, notes, terms } from '#/server/db/schema/notes'
import type { Depth } from '#/server/engines/contract'
import type { LinkOutcome } from '#/server/links/open-link'

import { cardFormat, depths, formats } from '../shared/formats'
import { noteCategoryId, type Transaction } from './assemble'
import { sourcesOf } from './card-view'
import { saveLevel } from './depth-save'
import { checkSources, isGroundingRedirect } from './links'
import { save } from './save'

export { readAgentCards, type AgentCard } from './agent-card-view'

export interface NextAgentCard {
	readonly depth: Depth
	readonly format: FormatId
	readonly instructions: string
	readonly schema: JsonSchema
}

type SaveError =
	| { readonly error: 'not_found' | 'archived' | 'private_no_term' | 'no_category' }
	| { readonly error: 'link_check_timeout' }
	| { readonly error: 'wrong_depth'; readonly expected: Depth | null }
	| { readonly error: 'invalid_card'; readonly issues: string[] }

interface SaveOutcome {
	readonly outcome: 'saved' | 'exists'
	readonly noteId: number
	readonly depth: Depth
	readonly format: string
	readonly sources: { kept: number; dropped: number }
	readonly uncertain: boolean
	readonly replacedDraft: boolean
}

function readState(tx: Transaction, noteId: number) {
	const subject = tx
		.select({
			status: notes.status,
			isPrivate: notes.isPrivate,
			term: terms.term,
			categoryId: categories.id,
			categoryFormat: categories.format,
		})
		.from(notes)
		.leftJoin(terms, eq(terms.id, notes.termId))
		.leftJoin(categories, eq(categories.id, noteCategoryId(tx)))
		.where(and(eq(notes.id, noteId), isNull(notes.deletedAt)))
		.get()

	if (subject === undefined) {
		return { error: 'not_found' } as const
	}

	if (subject.status === 'archived') {
		return { error: 'archived' } as const
	}

	if (subject.isPrivate && subject.term === null) {
		return { error: 'private_no_term' } as const
	}

	const levels = tx
		.select({
			id: explanations.id,
			depth: explanations.depth,
			format: explanations.format,
			draft: explanations.isDraft,
		})
		.from(explanations)
		.where(eq(explanations.noteId, noteId))
		.orderBy(desc(explanations.createdAt), desc(explanations.id))
		.all()

	// The first unfinished level can be a draft. It remains eligible for a first-wins replacement.
	const nextDepth = depths.find((depth) => !levels.some((row) => row.depth === depth && !row.draft))
	const format = levels.find((row) => row.depth === 1)?.format ?? subject.categoryFormat

	return { isPrivate: subject.isPrivate, categoryId: subject.categoryId, levels, nextDepth, format }
}

export function nextAgentCard(db: Db, noteId: number): NextAgentCard | null {
	const state = db.transaction((tx) => readState(tx, noteId))

	if (
		state.error !== undefined ||
		state.nextDepth === undefined ||
		state.format === null ||
		!isFormatId(state.format) ||
		(state.nextDepth === 1 && state.categoryId === null)
	) {
		return null
	}

	const { instructions, jsonSchema } = cardFormat(state.format, state.nextDepth)

	return { depth: state.nextDepth, format: state.format, instructions, schema: jsonSchema }
}

function existingCard(
	tx: Transaction,
	{
		noteId,
		depth,
		isPrivate,
	}: Pick<SaveAgentCardInput, 'noteId' | 'depth'> & { isPrivate: boolean },
	level: { id: number; format: string },
): SaveOutcome {
	const facts = isPrivate
		? undefined
		: tx
				.select({
					sources: sql<string>`${explanations.sources}`,
					uncertain: explanations.isUncertain,
				})
				.from(explanations)
				.where(eq(explanations.id, level.id))
				.get()

	return {
		outcome: 'exists',
		noteId,
		depth,
		format: level.format,
		sources: { kept: facts === undefined ? 0 : sourcesOf(facts).length, dropped: 0 },
		uncertain: facts?.uncertain ?? true,
		replacedDraft: false,
	}
}

interface SaveTarget {
	readonly format: FormatId
	readonly categoryId: number | null
	readonly replacedDraft: boolean
}

function readTarget(
	tx: Transaction,
	request: SaveAgentCardInput,
): SaveTarget | SaveOutcome | SaveError {
	const { noteId, depth } = request
	const state = readState(tx, noteId)

	if (state.error !== undefined) {
		return { error: state.error }
	}

	const existing = state.levels.find((row) => row.depth === depth && !row.draft)

	if (existing !== undefined) {
		return existingCard(tx, { noteId, depth, isPrivate: state.isPrivate }, existing)
	}

	if (state.nextDepth !== depth) {
		return { error: 'wrong_depth', expected: state.nextDepth ?? null }
	}

	if (
		state.format === null ||
		!isFormatId(state.format) ||
		(depth === 1 && state.categoryId === null)
	) {
		return { error: 'no_category' }
	}

	return {
		format: state.format,
		categoryId: state.categoryId,
		replacedDraft: state.levels.some((row) => row.depth === depth && row.draft),
	}
}

function describeIssue(issue: v.BaseIssue<unknown>): string {
	// Strict-object issues carry the caller's unknown property name as their last path segment.
	const unexpected = issue.type === 'strict_object' && issue.expected === 'never'
	const pathItems = unexpected ? issue.path?.slice(0, -1) : issue.path
	const path = pathItems?.map(({ key }) => String(key)).join('.')
	const field = path === undefined || path === '' ? 'card' : `card.${path}`

	return unexpected
		? `${field}: Unexpected field.`
		: `${field}: Value does not match the card schema.`
}

interface SaveAgentCardOptions {
	readonly db: Db
	readonly openLink: (url: string, signal: AbortSignal) => Promise<LinkOutcome>
	readonly language: string
	readonly signal: AbortSignal
}

interface SaveAgentCardInput {
	readonly noteId: number
	readonly depth: Depth
	readonly card: unknown
}

const promptVersion = 'mcp-1'

export async function saveAgentCard(
	{ db, openLink, language, signal }: SaveAgentCardOptions,
	request: SaveAgentCardInput,
): Promise<SaveOutcome | SaveError> {
	const { noteId, depth, card } = request
	const target = db.transaction((tx) => readTarget(tx, request))

	if ('outcome' in target || 'error' in target) {
		return target
	}

	const { format } = target
	const parsed = v.safeParse(formats[format].levels[depth].schema, card)

	if (!parsed.success) {
		const issues = parsed.issues.map((issue) => describeIssue(issue))

		return { error: 'invalid_card', issues: [...new Set(issues)].slice(0, 20) }
	}

	const submitted = parsed.output.sources
	const sources = submitted.filter(({ url }) => !isGroundingRedirect(url))

	// The network wait is bounded and runs between transactions.
	const linkSignal = AbortSignal.any([signal, AbortSignal.timeout(15_000)])
	const linkCheck = { open: openLink, signal: linkSignal }
	let output

	try {
		output = await checkSources({ ...parsed.output, sources }, linkCheck)
		linkSignal.throwIfAborted()
	} catch (error) {
		if (linkSignal.aborted) {
			return { error: 'link_check_timeout' }
		}

		throw error
	}

	return db.transaction(
		(tx): SaveOutcome | SaveError => {
			// The note, its format or a competing card can have changed during the link check.
			const current = readTarget(tx, request)

			if ('outcome' in current || 'error' in current) {
				return current
			}

			if (current.format !== format) {
				return { error: 'invalid_card', issues: ['card: The format changed. Read the note again.'] }
			}

			const input = { output: { id: format }, language }

			const result = {
				output,
				engine: 'mcp',
				model: null,
				draft: false as const,
				searchSuggestions: null,
				elapsedMs: 0,
			}

			if (depth === 1) {
				if (current.categoryId === null) {
					return { error: 'no_category' }
				}

				save(
					tx,
					{ noteId, categoryId: current.categoryId, input, promptVersion, markReady: true },
					result,
				)
			} else {
				saveLevel(tx, { noteId, depth, input, promptVersion }, result)
			}

			return {
				outcome: 'saved',
				noteId,
				depth,
				format,
				sources: { kept: output.sources.length, dropped: submitted.length - output.sources.length },
				uncertain: output.uncertain,
				replacedDraft: current.replacedDraft,
			}
		},
		{ behavior: 'immediate' },
	)
}
