// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { Buffer } from 'node:buffer'
import * as v from 'valibot'

import { noteStatuses } from '#/server/db/schema/notes'

import { noteRange } from './note-range'
import type { ListedNote, McpPorts } from './ports'
import {
	defineTool,
	invalidArguments,
	savedData,
	toolError,
	type ResearchEntry,
	type ToolDefinition,
	type ToolOutput,
} from './tool'
import type { RpcArguments } from './transport'

export const instructions = `Use the tools to read notes, save the next research card, mark notes, or queue research. When asked to research notes or go deeper, read each one with note_get and write its next card with card_save. Use research_queue only when asked to queue the work for stockpot's own engine. ${savedData}`

const positiveId = v.pipe(
	v.number(),
	v.integer(),
	v.minValue(1),
	v.maxValue(Number.MAX_SAFE_INTEGER),
)

const dateText = v.pipe(v.string(), v.isoDate())

const day = v.union([v.literal('today'), v.literal('yesterday'), dateText])

const cursorInput = v.pipe(v.string(), v.maxLength(64))

const limitInput = v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(50))

const listInput = v.strictObject({
	day: v.optional(day),
	from: v.optional(dateText),
	to: v.optional(dateText),
	categoryId: v.optional(positiveId),
	status: v.optional(v.picklist(noteStatuses)),
	cursor: v.optional(cursorInput),
	limit: v.optional(limitInput, 20),
})

const getInput = v.strictObject({ noteId: positiveId })

const saveInput = v.strictObject({
	noteId: positiveId,
	depth: v.picklist([1, 2, 3]),
	card: v.looseObject({}),
})

const marks = ['read', 'unread', 'archived', 'kept', 'unkept'] as const

const changes = {
	read: { status: 'read' },
	unread: { status: 'ready' },
	archived: { status: 'archived' },
	kept: { kept: true },
	unkept: { kept: false },
} as const satisfies Record<(typeof marks)[number], Parameters<McpPorts['markNote']>[1]>

const markInput = v.strictObject({ noteId: positiveId, mark: v.picklist(marks) })

const queueInput = v.strictObject({
	noteIds: v.pipe(v.array(positiveId), v.minLength(1), v.maxLength(20)),
	level: v.picklist(['first', 'next']),
})

type ListInput = v.InferOutput<typeof listInput>

function visibleNote(note: ListedNote): ListedNote {
	return {
		id: note.id,
		createdAt: note.createdAt,
		status: note.status,
		private: note.private,
		kept: note.kept,
		category: note.category,
		term: note.term,
		text: note.private ? null : note.text,
		url: note.private ? null : note.url,
		hasContext: !note.private && note.hasContext,
		cardDepths: note.cardDepths,
	}
}

const notesBudgetBytes = 192 * 1024

function fitNotes(page: readonly ListedNote[]): ListedNote[] {
	const notes: ListedNote[] = []
	// The array brackets appear in both copies.
	let bytes = 4

	for (const row of page) {
		const note = visibleNote(row)
		const json = JSON.stringify(note)
		// Count both structured JSON and its escaped text copy, excluding the outer string quotes.
		bytes += Buffer.byteLength(json) + Buffer.byteLength(JSON.stringify(json)) - 2

		if (notes.length > 0 && bytes > notesBudgetBytes) {
			break
		}

		notes.push(note)
		// A comma in each copy if another note follows.
		bytes += 2
	}

	return notes
}

function listNotes(input: ListInput, ports: McpPorts): ToolOutput {
	const timeZone = ports.timeZone()
	const range = noteRange(input, ports.now, timeZone)

	if (range !== null && 'issues' in range) {
		return invalidArguments(range.issues)
	}

	const { status, categoryId, cursor, limit } = input
	const page = ports.listNotes({ ...range, status, categoryId, cursor, limit })

	if ('error' in page) {
		return toolError(page)
	}

	const notes = fitNotes(page.notes)
	const last = notes.at(-1)

	const nextCursor =
		last && notes.length < page.notes.length ? ports.noteCursor(last) : page.nextCursor

	return {
		count: notes.length,
		isError: false,
		data: {
			timeZone,
			range:
				range === null ? null : { from: range.from.toISOString(), to: range.before.toISOString() },
			notes,
			nextCursor,
		},
	}
}

function getNote({ noteId }: v.InferOutput<typeof getInput>, ports: McpPorts): ToolOutput {
	const note = ports.getNote(noteId)

	if (note === undefined) {
		return toolError({ error: 'not_found' }, 1)
	}

	return {
		count: 1,
		isError: false,
		data: {
			note: { ...visibleNote(note), context: note.private ? null : note.context },
			cards: note.private ? [] : ports.readCards(noteId),
			next: ports.nextCard(noteId),
		},
	}
}

async function saveCard(
	input: v.InferOutput<typeof saveInput>,
	ports: McpPorts,
	args: RpcArguments,
): Promise<ToolOutput> {
	const { card } = args

	// LooseObject also accepts arrays and drops some keys. Pass the original object to the format validator.
	if (Array.isArray(card)) {
		return invalidArguments(['card: Use a JSON object.'])
	}

	const result = await ports.saveCard({ ...input, card })

	return 'error' in result ? toolError(result, 1) : { data: result, count: 1, isError: false }
}

function markNote({ noteId, mark }: v.InferOutput<typeof markInput>, ports: McpPorts): ToolOutput {
	const result = ports.markNote(noteId, changes[mark])

	return 'error' in result
		? toolError(result, 1)
		: { data: { noteId, ...result }, count: 1, isError: false }
}

async function queueResearch(
	{ noteIds, level }: v.InferOutput<typeof queueInput>,
	ports: McpPorts,
): Promise<ToolOutput> {
	const count = noteIds.length

	if (level === 'first') {
		const results = await ports.researchFirst(noteIds)

		return 'error' in results
			? toolError(results, count)
			: { data: { results }, count, isError: false }
	}

	const results: ResearchEntry[] = []

	for (const noteId of new Set(noteIds)) {
		// oxlint-disable-next-line eslint/no-await-in-loop -- Stop enqueueing when the runner becomes unavailable.
		const result = await ports.researchNext(noteId, { now: true })

		if ('error' in result) {
			return toolError(result, count)
		}

		const { depth, ...outcome } = result
		results.push(depth === null ? outcome : { ...outcome, depth })
	}

	return { data: { results }, count, isError: false }
}

const readOnly = { readOnlyHint: true, openWorldHint: false }

const write = { readOnlyHint: false, destructiveHint: false, idempotentHint: true }

const tools = {
	notes_list: defineTool(
		{
			title: 'List notes',
			description:
				'List newest notes first. Use one local day or an inclusive from/to range of up to 31 days. The result reports the UTC bounds, with to exclusive. Use nextCursor to continue.',
			annotations: readOnly,
		},
		listInput,
		listNotes,
	),
	note_get: defineTool(
		{
			title: 'Read a note',
			description:
				'Read a note, its cards, and the format for the next card. Private notes omit text, URL, context, and cards.',
			annotations: readOnly,
		},
		getInput,
		getNote,
	),
	card_save: defineTool(
		{
			title: 'Save a research card',
			description: 'Save the next research card using the depth and schema returned by note_get.',
			annotations: { ...write, destructiveHint: true, openWorldHint: true },
		},
		saveInput,
		saveCard,
	),
	note_mark: defineTool(
		{
			title: 'Mark a note',
			description: 'Mark a note read, unread, archived, kept, or unkept.',
			annotations: { ...write, destructiveHint: true, openWorldHint: false },
		},
		markInput,
		markNote,
	),
	research_queue: defineTool(
		{
			title: 'Queue research',
			description: 'Queue first or next level research for up to 20 note IDs.',
			annotations: { ...write, openWorldHint: true },
		},
		queueInput,
		queueResearch,
	),
}

export function isToolName(name: string): name is keyof typeof tools {
	return Object.hasOwn(tools, name)
}

export function listToolDefinitions(): readonly (ToolDefinition & { name: string })[] {
	return Object.entries(tools).map(
		([
			name,
			{
				definition: { title, description, inputSchema, annotations },
			},
		]) => ({ name, title, description, inputSchema, annotations }),
	)
}

export function callTool(
	name: keyof typeof tools,
	args: RpcArguments,
	ports: McpPorts,
): ToolOutput | Promise<ToolOutput> {
	return tools[name].run(args, ports)
}
