// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import type { JsonSchema } from '@valibot/to-json-schema'

import type { FormatId } from '#/lib/format-ids'
import type { NoteStatus } from '#/server/db/schema/notes'
import type { Depth, JsonValue } from '#/server/engines/contract'

export interface ListedNote {
	readonly id: number
	readonly createdAt: string
	readonly status: NoteStatus
	readonly private: boolean
	readonly kept: boolean
	readonly category: { id: number; name: string } | null
	readonly term: string | null
	readonly text: string | null
	readonly url: string | null
	readonly hasContext: boolean
	readonly cardDepths: readonly number[]
}

interface NoteQuery {
	readonly from?: Date
	readonly before?: Date
	readonly status?: NoteStatus
	readonly categoryId?: number
	readonly cursor?: string
	readonly limit?: number
}

type NotesPage =
	| { readonly notes: readonly ListedNote[]; readonly nextCursor: string | null }
	| { readonly error: 'invalid_cursor'; readonly issues: readonly string[] }

interface AgentCard {
	readonly depth: Depth
	readonly format: string
	readonly body: Readonly<Record<string, JsonValue>>
	readonly sources: readonly { title: string; url: string }[]
	readonly uncertain: boolean
	readonly draft: boolean
	readonly writtenBy: 'engine' | 'mcp'
	readonly createdAt: string
}

interface NextCard {
	readonly depth: Depth
	readonly format: FormatId
	readonly instructions: string
	readonly schema: JsonSchema
}

interface SaveCardInput {
	readonly noteId: number
	readonly depth: Depth
	readonly card: unknown
}

type SaveCardResult =
	| {
			readonly outcome: 'saved' | 'exists'
			readonly noteId: number
			readonly depth: Depth
			readonly format: string
			readonly sources: { kept: number; dropped: number }
			readonly uncertain: boolean
			readonly replacedDraft: boolean
	  }
	| {
			readonly error:
				'not_found' | 'archived' | 'private_no_term' | 'no_category' | 'link_check_timeout'
	  }
	| { readonly error: 'wrong_depth'; readonly expected: Depth | null }
	| { readonly error: 'invalid_card'; readonly issues: readonly string[] }

type MarkChange = { readonly status: 'read' | 'ready' | 'archived' } | { readonly kept: boolean }

type MarkResult =
	| {
			readonly outcome: 'changed' | 'unchanged'
			readonly status: NoteStatus
			readonly kept: boolean
	  }
	| { readonly error: 'not_found' }
	| { readonly error: 'status_conflict'; readonly from: NoteStatus; readonly to: NoteStatus }

interface ResearchFirstResult {
	readonly id: number
	readonly outcome: 'queued' | 'pending' | 'done' | 'not_found'
}

interface ResearchNextResult {
	readonly id: number
	readonly outcome: 'queued' | 'pending' | 'deepest' | 'no_card' | 'not_found'
	readonly depth: 2 | 3 | null
}

interface JobsUnavailable {
	readonly error: 'jobs_unavailable'
}

export interface McpPorts {
	readonly listNotes: (query: NoteQuery) => NotesPage
	readonly noteCursor: (note: Pick<ListedNote, 'createdAt' | 'id'>) => string
	readonly getNote: (id: number) => (ListedNote & { readonly context: string | null }) | undefined
	readonly readCards: (id: number) => readonly AgentCard[]
	readonly nextCard: (id: number) => NextCard | null
	readonly saveCard: (input: SaveCardInput) => Promise<SaveCardResult>
	/** Checks for an unchanged value and applies the change together, using the current note state. */
	readonly markNote: (id: number, change: MarkChange) => MarkResult
	readonly researchFirst: (
		ids: readonly number[],
	) => Promise<readonly ResearchFirstResult[] | JobsUnavailable>
	readonly researchNext: (
		id: number,
		options: { now: true },
	) => Promise<ResearchNextResult | JobsUnavailable>
	readonly timeZone: () => string
	readonly now: () => Date
}
