// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { describe, expect, it } from 'bun:test'
import { cardView, jobView, levelCard, levels, type LevelParts } from '#tests/factories/card-views'

import { cardLayout, type CardLayout } from './card-panel'
import { researchSteps } from './card-steps'

const progress = { step: 'searching', questions: 5, searched: 2, pages: 14 } as const

const askedNow = jobView({ priority: 'now', ahead: 1 })

const writing = jobView({ state: 'researching' })

function withLevels(...given: LevelParts[]) {
	return cardView('vocabulary', { note: { status: 'read' }, levels: levels(...given) })
}

/** A technology card with these levels, whatever level was picked. */
function answer(...given: LevelParts[]) {
	return cardLayout(
		cardView('technology', { note: { status: 'read' }, levels: levels(...given) }),
		3,
	)
}

function ideaAt(step: 'planning' | 'searching' | 'writing') {
	return cardView('report', { research: { progress: { ...progress, step } } })
}

/** What a level shows, apart from its blocks. */
function summary(layout: CardLayout) {
	const { panel } = layout

	return {
		panel: panel.kind === 'wait' ? panel.reason : 'blocks',
		flag: layout.flag,
		buttons: panel.kind === 'wait' ? panel.buttons : [],
		levels: layout.levels?.map(({ state }) => state) ?? null,
		actions: layout.actions?.map(({ key }) => key) ?? null,
	}
}

describe('card panel levels', () => {
	describe('a deeper level of a word', () => {
		const first = { card: levelCard('vocabulary', 1) }

		const failure = {
			kind: 'error',
			cause: null,
			attempts: 1,
			at: '2026-11-19T06:41:00Z',
		} as const

		it('shows a written level 2 with its own flag', () => {
			const second = levelCard('vocabulary', 2, { isUncertain: true })
			const view = withLevels(first, { card: second })

			expect(summary(cardLayout(view, 2))).toMatchObject({
				panel: 'blocks',
				flag: 'unsure',
				levels: ['ready', 'ready', 'none'],
			})
		})

		it.each([false, true])(
			'includes the redo failure on a card with isDraft=%p only for the draft',
			(isDraft) => {
				const card = levelCard('vocabulary', 2, { isDraft })
				const redoFailure = { ...failure, kind: 'auth', engine: 'gemini' } as const
				const view = withLevels(first, { card, failure: redoFailure })

				expect(cardLayout(view, 2).panel).toMatchObject({
					kind: 'blocks',
					redoFailure: isDraft ? redoFailure : null,
				})
			},
		)

		it('offers retry and Engine settings after a sign-in failure', () => {
			const signedOut = { ...failure, kind: 'auth', engine: 'agent-command' } as const
			const view = withLevels(first, { failure: signedOut })

			expect(cardLayout(view, 2).panel).toMatchObject({
				reason: 'levelFailed',
				buttons: ['retryLevel', 'engineSettings'],
			})
		})

		it.each([
			{
				name: 'comes tonight with Research now',
				job: jobView(),
				reason: 'levelTonight',
				buttons: ['researchLevel'],
				state: 'queued',
			},
			{
				name: 'waits in the queue',
				job: askedNow,
				reason: 'levelQueued',
				buttons: [],
				state: 'queued',
			},
			{
				name: 'is being written',
				job: writing,
				reason: 'levelResearching',
				buttons: [],
				state: 'researching',
			},
		] as const)('$name', ({ job, reason, buttons, state }) => {
			const layout = cardLayout(withLevels(first, { job }), 2)

			expect(summary(layout)).toMatchObject({
				panel: reason,
				buttons,
				levels: ['ready', state, 'none'],
				actions: null,
			})
		})

		it('offers the next level with Research now, and the one after it with nothing', () => {
			const view = withLevels(first)

			expect(view.levels[1]).not.toHaveProperty('failure')
			expect([summary(cardLayout(view, 2)), summary(cardLayout(view, 3))]).toMatchObject([
				{ panel: 'levelNotWritten', buttons: ['researchLevel'] },
				{ panel: 'levelAfter', buttons: [] },
			])
		})

		it.each([
			{ kind: 'error', cause: null, buttons: ['retryLevel'] },
			{ kind: 'error', cause: 'no_engine', buttons: ['retryLevel', 'engineSettings'] },
			{ kind: 'auth', cause: null, buttons: ['retryLevel', 'engineSettings'] },
		] as const)('shows the $kind failure with cause $cause', ({ kind, cause, buttons }) => {
			const layout = cardLayout(withLevels(first, { failure: { ...failure, kind, cause } }), 2)

			expect(layout.panel).toMatchObject({ reason: 'levelFailed', tone: 'danger', buttons })
			expect(layout.levels?.[1].state).toBe('none')
		})

		it.each([
			{ job: jobView(), reason: 'levelFailed', buttons: ['retryLevel', 'engineSettings'] },
			{ job: askedNow, reason: 'levelQueued', buttons: [] },
			{ job: writing, reason: 'levelResearching', buttons: [] },
		])('shows $reason when the next level has a job and a failure', ({ job, reason, buttons }) => {
			const layout = cardLayout(
				withLevels(first, { job, failure: { ...failure, cause: 'no_engine' } }),
				2,
			)

			expect(layout.panel).toMatchObject({ reason, buttons })
		})

		it.each([
			{ job: jobView(), reason: 'levelFailed', buttons: ['retryLevel', 'engineSettings'] },
			{ job: askedNow, reason: 'levelQueued', buttons: [] },
		])(
			'shows $reason when the next level has a job and a rejected key',
			({ job, reason, buttons }) => {
				const layout = cardLayout(
					withLevels(first, { job, failure: { ...failure, kind: 'auth' } }),
					2,
				)

				expect(layout.panel).toMatchObject({ reason, buttons })
			},
		)

		it('shows a nightly job on level 3 while level 2 is unwritten', () => {
			const view = withLevels(first, {}, { job: jobView(), failure })

			expect(cardLayout(view, 3).panel).toMatchObject({
				reason: 'levelTonight',
				buttons: ['researchLevel'],
			})
		})

		it('keeps level 3 waiting for level 2 while it is unwritten', () => {
			const view = withLevels(first, {}, { failure })

			expect(cardLayout(view, 3).panel).toMatchObject({ reason: 'levelAfter', buttons: [] })
		})
	})

	describe('a card without a depth switch', () => {
		const first = { card: levelCard('technology', 1) }
		const second = { card: levelCard('technology', 2, { isUncertain: true }) }
		const third = { card: levelCard('technology', 3) }

		it('shows every level written before in order, whatever level was picked', () => {
			const { panel, parts, flag, levels: tabs, actions } = answer(first, second, third)

			expect(panel).toMatchObject({ kind: 'blocks', depth: 1, card: first.card })
			expect(parts).toMatchObject([
				{ kind: 'blocks', depth: 2, card: second.card, banner: 'unsure', canGoDeeper: false },
				{ kind: 'blocks', depth: 3, card: third.card, banner: null },
			])
			expect([flag, tabs]).toEqual([null, null])
			expect(actions?.map(({ key }) => key)).toEqual(['got', 'keep', 'delete'])
		})

		it('keeps a place for a part that a job is still to write', () => {
			const { parts } = answer(first, second, { job: writing })

			expect(parts).toMatchObject([
				{ kind: 'blocks', depth: 2 },
				{ kind: 'awaited', depth: 3, job: writing },
			])
		})

		it('shows nothing for a part that nobody asked for or that failed', () => {
			const failure = { kind: 'timeout', attempts: 3, at: '2026-11-19T06:41:00Z' } as const

			expect(answer(first, { failure: { ...failure, cause: null } }).parts).toEqual([])
		})

		it('says why the draft of a further part was not rewritten', () => {
			const failure = {
				kind: 'auth',
				cause: null,
				attempts: 1,
				at: '2026-11-19T06:41:00Z',
			} as const

			const draft = levelCard('technology', 2, { isDraft: true })

			expect(answer(first, { card: draft, failure }).parts).toMatchObject([
				{ banner: 'draft', redoFailure: failure },
			])
		})
	})

	describe('researchSteps', () => {
		it('plans first, then searches, then writes', () => {
			expect(researchSteps(ideaAt('planning'))?.map(({ key, state }) => `${key} ${state}`)).toEqual(
				['planning active', 'search todo', 'write todo'],
			)
			expect(researchSteps(ideaAt('writing'))).toEqual([
				{ key: 'split', state: 'done', count: 5 },
				{ key: 'searched', state: 'done', count: 14 },
				{ key: 'writing', state: 'active', count: null },
			])
		})

		it('has no steps without progress', () => {
			expect(researchSteps(cardView('report'))).toBeNull()
		})
	})
})
