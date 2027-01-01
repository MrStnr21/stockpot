// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { describe, expect, it } from 'bun:test'
import { earlierStoredBodies, storedBody, type StoredBodyJson } from '#tests/factories/card-bodies'

import type { Block } from '#/features/research/shared/blocks'
import { depths } from '#/features/research/shared/formats'
import { formatIds, type FormatId } from '#/lib/format-ids'
import type { Depth } from '#/server/engines/contract'

import { readCardBody } from './card-body'

const deeper = ['text howItWorks', 'list tradeoffs']

const handsOn = ['steps steps', 'code example']

const answer = [
	'text inShort',
	'text howItWorks',
	'text example',
	'list seenIn',
	'list tradeoffs',
	'compare options',
	'text howToUse',
]

/* Each format and depth with the blocks its sample card becomes, in the order the Cards boards draw
 * them. A sample's `null` fields and empty lists are left out (a card's code, a report's gaps). */
const expected: Record<FormatId, Record<Depth, string[]>> = {
	vocabulary: {
		1: ['text translation', 'examples examples', 'list modelSentences', 'note mistake'],
		2: ['text nuance', 'pairs synonyms', 'tags collocations'],
		3: ['exercises exercises'],
	},
	technology: { 1: answer.toSpliced(3, 0, 'code code'), 2: deeper, 3: handsOn },
	comparison: { 1: answer, 2: deeper, 3: handsOn },
	// The sample is a law, so one sentence stands where its options would.
	concept: { 1: answer.with(5, 'text options'), 2: deeper, 3: handsOn },
	report: {
		1: [
			'text inShort',
			'text background',
			'text example',
			'compare existing',
			'pairs approaches',
			'text recommendation',
			'list risks',
			'steps firstSteps',
		],
		2: ['text recommendation', 'text architecture', 'list unknowns', 'text effort'],
		3: ['text prototype', 'pairs milestones', 'tags tools'],
	},
	brief: { 1: ['text explanation'], 2: deeper, 3: handsOn },
}

const cases = formatIds.flatMap((format) =>
	depths.map((depth) => [format, depth, expected[format][depth]] as const),
)

function read(format: FormatId, depth: Depth, changes: StoredBodyJson = {}) {
	return readCardBody(format, depth, { body: storedBody(format, depth, changes) })
}

function outline(blocks: readonly Block[] | null) {
	return blocks?.map(({ kind, heading }) => `${kind} ${heading}`) ?? null
}

describe('readCardBody', () => {
	it.each(cases)(
		'maps a %s body at depth %d to its blocks in board order',
		(format, depth, blocks) => {
			expect(outline(read(format, depth))).toEqual(blocks)
		},
	)

	it('keeps an optional field in its place once it is filled', () => {
		expect(outline(read('comparison', 1, { code: 'docker run' }))?.at(3)).toBe('code code')
		expect(outline(read('report', 1, { gaps: ['Who pays for it?'] }))?.at(-1)).toBe('list gaps')
	})

	it('names the second field of each pair as its note', () => {
		const synonyms = read('vocabulary', 2, {
			synonyms: [{ word: 'fluke', difference: 'Luck, not insight.' }],
		})

		const approaches = read('report', 1, {
			approaches: [{ name: 'A browser extension', tradeoff: 'Easy to ship, one browser.' }],
		})

		const milestones = read('report', 3, {
			milestones: [{ name: 'Parser', outcome: 'Units come out right.' }],
		})

		expect([synonyms?.[1], approaches?.[4], milestones?.[1]]).toEqual([
			{
				kind: 'pairs',
				heading: 'synonyms',
				items: [{ name: 'fluke', note: 'Luck, not insight.' }],
			},
			{
				kind: 'pairs',
				heading: 'approaches',
				items: [{ name: 'A browser extension', note: 'Easy to ship, one browser.' }],
			},
			{
				kind: 'pairs',
				heading: 'milestones',
				items: [{ name: 'Parser', note: 'Units come out right.' }],
			},
		])
	})

	it.each([
		['technology', ['text whatItIs', 'text analogy']],
		['comparison', ['text whatItIs', 'compare alternatives', 'tags worksWith']],
		['concept', ['text explanation', 'text analogy', 'text example', 'list seenIn']],
		[
			'report',
			['text inShort', 'pairs existing', 'pairs approaches', 'list risks', 'steps firstSteps'],
		],
		['brief', ['text explanation']],
	] as const)('still reads a first %s card from before prompt version 4', (format, blocks) => {
		expect(outline(readCardBody(format, 1, { body: earlierStoredBodies[format] }))).toEqual([
			...blocks,
		])
	})

	it('keeps the page of each option, and null for one nobody checked', () => {
		const option = { name: 'Podman', pros: 'No daemon.', cons: 'Fewer guides.' }

		const items = [
			{ ...option, source: 'https://podman.io/' },
			{ ...option, source: null },
		]

		const blocks = read('technology', 1, { alternatives: items })

		expect(blocks?.find(({ heading }) => heading === 'options')).toEqual({
			kind: 'compare',
			heading: 'options',
			items,
		})
	})

	it('reads an escaped quote as a plain one, except in code and addresses', () => {
		const option = {
			name: 'Podman',
			cons: 'Fewer guides.',
			source: String.raw`https://a.example/?q=\"b\"`,
		}

		const answered = read('technology', 1, {
			code: String.raw`echo "{\"id\": 1}"`,
			alternatives: [{ ...option, pros: String.raw`No \"daemon\".` }],
		})

		const word = read('vocabulary', 1, { mistake: String.raw`Say \"though\", not \"but\".` })

		expect(answered?.find(({ kind }) => kind === 'code')).toMatchObject({
			text: String.raw`echo "{\"id\": 1}"`,
		})
		expect(answered?.find(({ kind }) => kind === 'compare')).toMatchObject({
			items: [{ ...option, pros: 'No "daemon".' }],
		})
		expect(word?.at(-1)).toMatchObject({ kind: 'note', text: 'Say "though", not "but".' })
	})

	it('leaves out a field name that an engine wrote where a sentence belongs', () => {
		const sentence = 'It’s easy to overlook small details.'
		const word = read('vocabulary', 1, { modelSentences: [sentence, 'translation'] })

		expect(word?.find(({ heading }) => heading === 'modelSentences')).toEqual({
			kind: 'list',
			heading: 'modelSentences',
			items: [sentence],
		})
	})

	it('leaves out the section when every sentence is a field name', () => {
		const word = read('vocabulary', 1, { modelSentences: ['examples', ' translation '] })

		expect(outline(word)).toEqual(['text translation', 'examples examples', 'note mistake'])
	})

	it('keeps a sentence that only contains a field name, and short ones', () => {
		const items = ['The translation is wrong.', 'Translation?', 'Overlook it.']
		const word = read('vocabulary', 1, { modelSentences: items })

		expect(word?.find(({ heading }) => heading === 'modelSentences')).toMatchObject({ items })
	})

	it('splits text on blank lines and trims it', () => {
		const blocks = read('technology', 2, { howItWorks: '  First part.\n\nSecond part.\n  \n' })

		expect(blocks?.[0]).toEqual({
			kind: 'text',
			heading: 'howItWorks',
			paragraphs: ['First part.', 'Second part.'],
		})
	})

	it.each([
		['a partial body', { sense: 'Embedded database', summary: 'A database in a file.' }],
		['a body with a field the level does not have', { ...storedBody('technology', 1), extra: 'x' }],
		['a body with a field of the wrong type', { ...storedBody('technology', 1), summary: 42 }],
		['a body that kept its sources', { ...storedBody('technology', 1), sources: [] }],
		['a list', ['not', 'a', 'card']],
		['null', null],
	])('reads %s as null without throwing', (_name, body) => {
		expect(readCardBody('technology', 1, { body })).toBeNull()
	})
})
