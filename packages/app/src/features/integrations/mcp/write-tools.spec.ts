// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { describe, expect, it, mock } from 'bun:test'
import { cardFactories } from '#tests/factories/cards'

import type { McpPorts } from './server'
import { call, expectData, expectToolError } from './test-helpers'

async function unavailable(): Promise<{ error: 'jobs_unavailable' }> {
	return { error: 'jobs_unavailable' }
}

describe('MCP write tools', () => {
	describe('card_save', () => {
		const card = cardFactories.brief[1].build()
		const input = { noteId: 1, depth: 1, card } as const

		it.each(['saved', 'exists'] as const)(
			'returns %s through the stage-one port',
			async (outcome) => {
				const result = {
					outcome,
					noteId: input.noteId,
					depth: input.depth,
					format: 'brief',
					sources: { kept: 0, dropped: 0 },
					uncertain: true,
					replacedDraft: false,
				}

				const saveCard = mock(async () => result)
				const response = await call('card_save', input, { saveCard })

				expect(saveCard).toHaveBeenCalledWith(input)
				expectData(response, result)
			},
		)

		it.each([
			{ error: 'not_found' },
			{ error: 'archived' },
			{ error: 'private_no_term' },
			{ error: 'no_category' },
			{ error: 'link_check_timeout' },
			{ error: 'wrong_depth', expected: 2 },
			{ error: 'wrong_depth', expected: null },
			{ error: 'invalid_card', issues: ['card.sources: Value does not match the card schema.'] },
		] as const)('returns the safe domain error %j', async (error) => {
			expectData(await call('card_save', input, { saveCard: async () => error }), error, true)
		})

		it.each([
			[{ noteId: 1, depth: 1, card: [] }, 'card'],
			[{ noteId: 1, depth: 1 }, 'card'],
			[{ noteId: 1, depth: 4, card: {} }, 'depth'],
		])('rejects %j before calling the save port', async (args, field) => {
			expectToolError(await call('card_save', args), 'invalid_arguments', field)
		})

		it('preserves even unexpected card keys for the format validator', async () => {
			const cardWithExtraKey = { ...card, ['__proto__']: 'unexpected-field' }
			const error = { error: 'invalid_card', issues: ['card: Unexpected field.'] } as const
			const saveCard = mock(async () => error)
			const response = await call('card_save', { ...input, card: cardWithExtraKey }, { saveCard })

			expect(saveCard).toHaveBeenCalledWith({ ...input, card: cardWithExtraKey })
			expectData(response, error, true)
		})
	})

	describe('note_mark', () => {
		it.each([
			{
				mark: 'read',
				change: { status: 'read' },
				result: { status: 'read', kept: false, outcome: 'changed' },
			},
			{
				mark: 'unread',
				change: { status: 'ready' },
				result: { status: 'ready', kept: false, outcome: 'changed' },
			},
			{
				mark: 'archived',
				change: { status: 'archived' },
				result: { status: 'archived', kept: false, outcome: 'changed' },
			},
			{
				mark: 'kept',
				change: { kept: true },
				result: { status: 'ready', kept: true, outcome: 'changed' },
			},
			{
				mark: 'unkept',
				change: { kept: false },
				result: { status: 'ready', kept: false, outcome: 'unchanged' },
			},
		] as const)(
			'maps $mark to the matching change and preserves the outcome',
			async ({ mark, change, result }) => {
				const markNote = mock(() => result)
				const response = await call('note_mark', { noteId: 1, mark }, { markNote })

				expect(markNote).toHaveBeenCalledWith(1, change)
				expectData(response, { noteId: 1, ...result })
			},
		)

		it.each([
			{ error: 'not_found' },
			{ error: 'status_conflict', from: 'new', to: 'read' },
		] as const)('returns %j', async (error) => {
			expectData(
				await call('note_mark', { noteId: 1, mark: 'read' }, { markNote: () => error }),
				error,
				true,
			)
		})
	})

	describe('research_queue', () => {
		it('queues first levels and preserves all per-note outcomes', async () => {
			const results = [
				{ id: 1, outcome: 'queued' },
				{ id: 2, outcome: 'pending' },
				{ id: 3, outcome: 'done' },
				{ id: 4, outcome: 'not_found' },
			] as const

			const researchFirst = mock(async () => results)

			const response = await call(
				'research_queue',
				{ noteIds: [1, 2, 3, 4], level: 'first' },
				{ researchFirst },
			)

			expect(researchFirst).toHaveBeenCalledWith([1, 2, 3, 4])
			expect(response.audit).toMatchObject({ tool: 'research_queue', count: 4 })
			expectData(response, { results })
		})

		it('queues next levels at now priority and retains named depths', async () => {
			const results = [
				{ id: 1, outcome: 'queued', depth: 2 },
				{ id: 2, outcome: 'pending', depth: 3 },
				{ id: 3, outcome: 'deepest', depth: 3 },
				{ id: 4, outcome: 'no_card', depth: null },
				{ id: 5, outcome: 'not_found', depth: null },
			] as const

			const researchNext = mock<McpPorts['researchNext']>(async (id) => results[id - 1])

			const response = await call(
				'research_queue',
				{ noteIds: [1, 2, 3, 4, 5, 1], level: 'next' },
				{ researchNext },
			)

			expect(researchNext.mock.calls).toEqual([1, 2, 3, 4, 5].map((id) => [id, { now: true }]))
			expectData(response, {
				results: [
					results[0],
					results[1],
					results[2],
					{ id: 4, outcome: 'no_card' },
					{ id: 5, outcome: 'not_found' },
				],
			})
		})

		it.each(['first', 'next'])('reports jobs_unavailable for %s', async (level) => {
			const response = await call(
				'research_queue',
				{ noteIds: [1], level },
				{
					researchFirst: unavailable,
					researchNext: unavailable,
				},
			)

			expectData(response, { error: 'jobs_unavailable' }, true)
		})

		it.each([
			[[], 'noteIds'],
			[Array.from({ length: 21 }, (_, index) => index + 1), 'noteIds'],
			[[0], 'noteIds.0'],
		])('rejects out-of-range note ids %j', async (noteIds, field) => {
			expectToolError(
				await call('research_queue', { noteIds, level: 'first' }),
				'invalid_arguments',
				field,
			)
		})
	})
})
