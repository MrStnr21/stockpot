// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

/*
 * Hand-written cards in every format and depth level, on public, generic terms. They show the shape an
 * engine must return; they are not the eval set (ENG-2), whose notes come from the owner.
 */
import { faker } from '@faker-js/faker'
import { Factory } from 'fishery'

import type { Card, Source } from '#/features/research/shared/formats'
import type { FormatId } from '#/lib/format-ids'
import type { Depth } from '#/server/engines/contract'

export const sourceFactory = Factory.define<Source>(() => ({
	title: faker.lorem.words(4),
	url: faker.internet.url(),
}))

export const vocabularyCardFactory = Factory.define<Card<'vocabulary', 1>>(() => ({
	sense: 'A lucky accident',
	aliases: ['serendipitous'],
	translation: 'a happy accident',
	partOfSpeech: 'noun',
	difficulty: 'medium',
	examples: [
		{
			text: 'Meeting her at the station was pure serendipity.',
			translation: 'Meeting her at the station was a lucky accident.',
		},
		{
			text: 'Many discoveries in science came about through serendipity.',
			translation: 'Many scientific discoveries happened by chance.',
		},
	],
	modelSentences: ['It was serendipity that we met.', 'By sheer serendipity, I found the book.'],
	mistake: 'Using it for any coincidence: it means a fortunate one.',
	sources: [],
	uncertain: false,
}))

export const vocabularyNuanceFactory = Factory.define<Card<'vocabulary', 2>>(() => ({
	nuance: 'Slightly literary; common in writing about discovery and in reflective speech.',
	synonyms: [{ word: 'chance', difference: 'Neutral; says nothing about the result being good.' }],
	collocations: ['pure serendipity', 'happy serendipity'],
	sources: [],
	uncertain: false,
}))

export const vocabularyPracticeFactory = Factory.define<Card<'vocabulary', 3>>(() => ({
	exercises: [
		{ prompt: 'Finding that café was pure ___.', answer: 'serendipity' },
		{ prompt: 'Make an adjective: a ___ meeting.', answer: 'serendipitous' },
		{ prompt: 'Is a missed train serendipity?', answer: 'No: serendipity is a lucky accident.' },
	],
	sources: [],
	uncertain: false,
}))

/** A source as a full answer cites it: with the claim it backs. */
export const citedSourceFactory = Factory.define<Card<'technology', 1>['sources'][number]>(() => ({
	...sourceFactory.build(),
	supports: faker.lorem.words(5),
}))

/** An option a card names, with the page that shows it is current. */
export const optionFactory = Factory.define<Card<'technology', 1>['alternatives'][number]>(() => ({
	name: faker.commerce.productName(),
	pros: faker.lorem.sentence(),
	cons: faker.lorem.sentence(),
	source: faker.internet.url(),
}))

export const technologyCardFactory = Factory.define<Card<'technology', 1>>(() => ({
	sense: 'Embedded SQL database engine',
	aliases: ['SQLite3'],
	summary: 'A SQL database engine that runs inside the application and keeps data in one file.',
	howItWorks:
		'The library reads and writes pages of one file.\n\nA lock lets one writer in at a time.',
	example: 'A notes app saves a note and reads it back after a restart, with no server running.',
	code: 'CREATE TABLE note (id INTEGER PRIMARY KEY, text TEXT NOT NULL);',
	seenIn: ['Phones, browsers and small web servers.'],
	tradeoffs: ['One writer at a time.', 'The file has to be on a local disk.'],
	alternatives: optionFactory.buildList(2),
	noAlternatives: null,
	howToUse: 'Take it for an app on one machine; take a server when several machines write.',
	sources: citedSourceFactory.buildList(2),
	uncertain: false,
}))

export const comparisonCardFactory = Factory.define<Card<'comparison', 1>>(() => ({
	sense: 'Container runtime',
	aliases: [],
	summary: 'A tool that builds and runs applications in isolated containers.',
	howItWorks: 'Containers share the host kernel; namespaces and control groups keep them apart.',
	example: 'An image built on a laptop starts the same way on a server.',
	code: null,
	seenIn: ['Build servers.'],
	tradeoffs: ['Weaker isolation than a separate kernel.', 'Images need regular updates.'],
	alternatives: optionFactory.buildList(3),
	noAlternatives: null,
	howToUse: 'Take it to ship a service with its dependencies.',
	sources: citedSourceFactory.buildList(2),
	uncertain: false,
}))

export const conceptCardFactory = Factory.define<Card<'concept', 1>>(() => ({
	sense: 'A measure that stops measuring once it is a target',
	aliases: ["Goodhart's law"],
	summary: 'Once people are rewarded for a number, the number stops telling the truth.',
	howItWorks: 'A number stands in for the goal. Pressure pays for any way of raising the number.',
	example: 'A help desk paid per closed ticket closes tickets without solving them.',
	code: null,
	seenIn: ['Sales targets.', 'Test coverage goals.'],
	tradeoffs: ['It does not say that measuring is useless.', 'A costly number is harder to game.'],
	alternatives: [],
	noAlternatives: 'None: it is an observation, not a method to swap for another.',
	howToUse: 'Ask for the cheapest way to raise the number without doing the work.',
	sources: citedSourceFactory.buildList(1),
	uncertain: false,
}))

export const reportCardFactory = Factory.define<Card<'report', 1>>(() => ({
	sense: 'A recipe scaler',
	aliases: [],
	summary: 'A web app that rescales a recipe to any number of servings, for home cooks.',
	background: 'Quantities scale; baking times and pan sizes do not.',
	example: 'Two eggs for four people become three for six.',
	existing: optionFactory.buildList(2),
	noExisting: null,
	approaches: [
		{
			name: 'Rule-based parser',
			tradeoff: 'Predictable, but brittle on odd recipe formats.',
		},
	],
	recommendation: 'Start with rules, and stop if the existing sites are good enough.',
	risks: ['Units that do not scale linearly, such as baking times.'],
	firstSteps: ['Collect twenty recipes in different formats.'],
	gaps: [],
	sources: citedSourceFactory.buildList(3),
	uncertain: true,
}))

export const briefCardFactory = Factory.define<Card<'brief', 1>>(() => ({
	sense: 'Unit of typographic measure',
	aliases: [],
	explanation: 'An em is a length equal to the current font size, used for spacing in type.',
	alternatives: [],
	noAlternatives: null,
	sources: citedSourceFactory.buildList(1),
	uncertain: false,
}))

export const reportFeasibilityFactory = Factory.define<Card<'report', 2>>(() => ({
	recommendation: 'Start with rule-based parsing: it covers most recipe sites and needs no model.',
	architecture:
		'A parser turns a pasted recipe into quantities and units; a scaler multiplies them.',
	unknowns: ['How many recipes use free-form quantities such as "a handful"?'],
	effort: 'A few weekends for a first version; unit conversion takes most of it.',
	sources: sourceFactory.buildList(2),
	uncertain: true,
}))

export const reportPlanFactory = Factory.define<Card<'report', 3>>(() => ({
	prototype: 'A page that scales one pasted recipe, tried on twenty real ones.',
	milestones: [{ name: 'Parser', outcome: 'Quantities and units come out of most recipes.' }],
	tools: ['A unit conversion library'],
	sources: sourceFactory.buildList(1),
	uncertain: false,
}))

/** Level 2 of every format that shares it. */
export const deeperCardFactory = Factory.define<Card<'technology', 2>>(() => ({
	howItWorks: 'Pages of a B-tree are read from the file on demand and cached in memory.',
	tradeoffs: ['One writer at a time, so heavy concurrent writes queue up.'],
	sources: sourceFactory.buildList(1),
	uncertain: false,
}))

/** Level 3 of every format that shares it. */
export const handsOnCardFactory = Factory.define<Card<'technology', 3>>(() => ({
	steps: ['Create a database file.', 'Add a table and query it.'],
	example: 'CREATE TABLE note (id INTEGER PRIMARY KEY, text TEXT NOT NULL);',
	sources: sourceFactory.buildList(2),
	uncertain: false,
}))

/** The sample factory for each format and depth level. */
export const cardFactories = {
	vocabulary: {
		1: vocabularyCardFactory,
		2: vocabularyNuanceFactory,
		3: vocabularyPracticeFactory,
	},
	technology: { 1: technologyCardFactory, 2: deeperCardFactory, 3: handsOnCardFactory },
	comparison: { 1: comparisonCardFactory, 2: deeperCardFactory, 3: handsOnCardFactory },
	concept: { 1: conceptCardFactory, 2: deeperCardFactory, 3: handsOnCardFactory },
	report: { 1: reportCardFactory, 2: reportFeasibilityFactory, 3: reportPlanFactory },
	brief: { 1: briefCardFactory, 2: deeperCardFactory, 3: handsOnCardFactory },
} as const satisfies { [F in FormatId]: { [D in Depth]: Factory<Card<F, D>> } }
