// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

/*
 * A research report on an idea the reader might build, written by the long-running `research` task.
 * Its levels go from the landscape (level 1) to the feasibility of one approach (2) to a build plan
 * (3), instead of the shared levels, which explain how a thing works.
 */
import * as v from 'valibot'

import { alternatives, alternativesRules, answerRules, citedSources } from './answer'
import { list, senseFields, sources, text, textOrNull, uncertain, type Format } from './common'

const approach = v.strictObject({
	name: text(80, 'The approach, named in a few words.'),
	tradeoff: text(400, 'Its main trade-off against the other ways to build it.'),
})

const landscape = v.strictObject({
	...senseFields,
	summary: text(
		700,
		'In two to four sentences: what the idea is and for whom, what makes it hard or crowded, and what you recommend doing about it.',
	),
	background: text(
		1500,
		'What the idea stands on, in one to three short paragraphs: the evidence that it works, the hard part underneath, the data or content it needs and on what terms, and what the existing solutions leave open, or that you found no clear gap.',
	),
	example: text(
		800,
		'One worked example of the core of the idea, with concrete input, numbers and result. Say so when the numbers are invented.',
	),
	existing: alternatives(
		'The closest products and projects that exist today, closest first, each against the idea as the note puts it.',
	),
	noExisting: textOrNull(
		240,
		'One sentence for an empty list: that you found no existing solution and, only if you could search, what you searched for; null when the list has any.',
	),
	approaches: list(
		approach,
		{ min: 1, max: 4 },
		'Ways to build it, or to build on something that exists, each with its main trade-off.',
	),
	recommendation: text(
		600,
		'The approach you would take, why, and what would change your mind. Building nothing, or building on an existing project, can be the answer.',
	),
	risks: list(
		text(300, 'One risk.'),
		{ min: 1, max: 5 },
		'What could make it fail: technical, legal (such as the licence of the data or content it needs), privacy, market. Say when each bites.',
	),
	firstSteps: list(
		text(300, 'One step.'),
		{ min: 1, max: 5 },
		'Concrete first steps, in order: the cheapest real test first, with a measure of when to go on and when to stop.',
	),
	gaps: list(
		text(300, 'One question the research could not answer.'),
		{ min: 0, max: 6 },
		'Open questions: what the research could not answer or did not reach before its time limit; empty when none.',
	),
	sources: citedSources(12),
	uncertain,
})

const feasibility = v.strictObject({
	recommendation: text(800, 'The approach you would take and why, building on the first report.'),
	architecture: text(
		2000,
		'How that approach would be built: the main parts and how they fit together.',
	),
	unknowns: list(
		text(300, 'One open question.'),
		{ min: 1, max: 6 },
		'What to find out before building, most important first.',
	),
	effort: text(
		500,
		'A rough estimate of the work for a first usable version, and what dominates it.',
	),
	sources: sources(10),
	uncertain,
})

const milestone = v.strictObject({
	name: text(80, 'The milestone.'),
	outcome: text(300, 'What works when it is done.'),
})

const buildPlan = v.strictObject({
	prototype: text(800, 'The smallest version that tests whether the idea works, and how to tell.'),
	milestones: list(
		milestone,
		{ min: 1, max: 6 },
		'Milestones from the prototype to a first usable version, in order.',
	),
	tools: list(
		text(80, 'One tool, library or service.'),
		{ min: 0, max: 8 },
		'Tools, libraries and services to build it with.',
	),
	sources: sources(10),
	uncertain,
})

export const report = {
	task: 'research',
	instructions:
		'Research an idea the reader is considering building. Search widely, read what you find and cite it; take the time the research needs.',
	levels: {
		1: {
			isDated: true,
			instructions: [
				'This is the first report on the idea: what it stands on, what exists already, how it could be built, what you recommend, what could go wrong and where to start. Make it thorough but tight: 650 to 900 words in all, sources apart, with about 70 for `summary`, 140 for `background`, 80 each for `example` and `recommendation`, and at most four items of 25 words in each list. Spell out the names of algorithms and licences too where each first appears: saying what one does is not enough. Name what you could not find out under `gaps`.',
				answerRules,
				alternativesRules('existing'),
				'Look for the closest matches first: products and projects that already do what the note says, for the reader it implies (their language, their country, self-hosted or not). Do not soften it when they cover the idea.',
			].join('\n\n'),
			schema: landscape,
		},
		2: {
			instructions:
				'This is the second report on the idea. The reader has read the first one: do not repeat it. Pick the most promising approach and test its feasibility: how it would be built, what is still unknown and how much work it is.',
			schema: feasibility,
		},
		3: {
			instructions:
				'This is the third report on the idea. The reader has read the earlier ones: do not repeat them. Turn the chosen approach into a build plan: a prototype first, then milestones and the tools to use.',
			schema: buildPlan,
		},
	},
} as const satisfies Format
