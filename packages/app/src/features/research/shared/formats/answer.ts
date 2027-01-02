// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

/*
 * The first card of every format but a word's: one full answer, from the idea to a decision, with
 * current alternatives and sources tied to claims. The owner approved this target in
 * evals/references/ (ENG-8). `technology`, `comparison` and `concept` share the whole shape, because a
 * category fixes the format while its notes vary: the AI category holds products and pure ideas alike.
 */
import * as v from 'valibot'

import {
	list,
	pageUrl,
	senseFields,
	text,
	textOrNull,
	uncertain,
	type Level,
	type List,
} from './common'

/** A source that says which claim it backs, so that a reader can trace the claim to it. */
const citedSource = v.strictObject({
	// A report failed the eval on a 274-character page title (2026-12-24), so a long one is cut here.
	title: text(300, 'The title of the page, shortened when it is long.'),
	url: pageUrl,
	supports: text(
		160,
		'What in this answer the page backs, in a few words, such as "The limit on file size".',
	),
})

export function citedSources(max: number): List<typeof citedSource> {
	return list(
		citedSource,
		{ min: 0, max },
		"The pages the key claims rest on, most important first, each once. Primary pages where they exist: official documentation, a specification, a paper, the maker's own post. Leave the list empty rather than add a page you did not open.",
	)
}

const alternative = v.strictObject({
	name: text(80, 'The option, by the name people look it up under.'),
	pros: text(220, 'What it does better, in one short concrete phrase.'),
	cons: text(220, 'What it does worse, in one short concrete phrase.'),
	source: v.pipe(
		v.nullable(pageUrl),
		v.description(
			'The primary page you opened in this task to check that the option is current and does what you say; null only when you cannot search or open pages.',
		),
	),
})

/** Two to four current options; an engine that cannot search leaves each `source` null. */
export function alternatives(description: string): List<typeof alternative> {
	return list(alternative, { min: 0, max: 4 }, description)
}

export const noAlternatives = textOrNull(
	240,
	'One sentence that says why there are no real alternatives, when the list is empty; null when the list has any.',
)

/** What every full answer asks for, whatever its fields. */
export const answerRules = [
	'Write it for someone new to the subject, in plain words and short sentences.',
	'The fields are parts of one text, read in order: each goes on from the one before, and no fact, example or comparison appears twice. Give substance, not padding.',
	'Spell out an abbreviation where it first matters, such as "content delivery network (CDN)", when the full form helps the reader; when the term itself is one, do it in the first sentence. Leave alone the ones every reader knows, such as HTTP, SQL or CPU.',
	"Search first. Rest every key claim on a primary page: official documentation, a specification, a paper or the maker's own post, rather than an encyclopedia, a marketing blog or a summary by someone else. Give a figure, version, date or quotation only when a page you opened states it, and do not make it stronger than the page does. When the page dates a figure, or it is more than a year old, give its year; give a price only with the plan it belongs to. Say that a product lacks something only when a page you opened says so: not finding it is no proof. What you saw only in a search result, open or leave out. Word your own judgement so that it reads as one.",
	'Use products, models and versions that are current today, in examples too: look up what the maker offers now rather than take the one that is written about most. Name an older one only as dated history, and say when it was.',
	'Write plain text: no Markdown, no backticks, no source numbers and no links. Only a line break may set off a numbered step.',
].join('\n')

/** How to pick and check alternatives; `where` names the field they go in. */
export function alternativesRules(where: string): string {
	return [
		`Under \`${where}\`, name the options that people really choose today, each with one concrete advantage and one concrete drawback: three or four when the field is crowded, two when it is not. Start from the best-known ones, not from the first search results.`,
		'Pick options that differ in kind, as the reader would weigh them: the usual default and a real step up or away, not several settings of one product. An option replaces the subject: a variant, a part or a forerunner of it is not one. Put the decisive differences in these rows and keep them out of the other fields.',
		'Before you name one, open a primary page for it in this task, such as its release page, repository or official documentation, and check that it is maintained and on offer now; that page is its `source`. A search result alone is not enough. Leave out an option you cannot confirm, and anything discontinued, superseded or only of historical interest.',
		'If you cannot search or open pages, name only well-established options and set every `source` to null: the card then says that they were not checked.',
	].join('\n')
}

/** The first card of `technology`, `comparison` and `concept`. */
export const answerLevel = {
	isDated: true,
	instructions: [
		'This is the first card about the term, and the only one most readers open, so it has to be a complete answer that still reads in about four minutes: 400 to 550 words in all, code and sources apart. That is a limit, not a goal: keep the facts that help the reader decide and leave the rest for the deeper cards.',
		answerRules,
		'A short form that is a name counts as an abbreviation too: of a type, an algorithm, a benchmark, a unit, a service or a group. Wherever it first appears, in a list item or the name of an option as well, give its full form or use plain words instead of it: saying only what it does is not enough. When its makers give it no full form, say what it is.',
		'Explain before you compare: what it is and what sets it apart, how it works, one worked example, where it is used, what it costs, the current alternatives, and how to decide.',
		alternativesRules('alternatives'),
		'Four to seven pages are usually enough for the whole answer; open several at once when you can.',
		'Anything people build, adopt or apply has alternatives, counting other ways to reach the same goal. Only something nobody chooses, such as a law, an effect or an observation, has none: leave the list empty and say so in `noAlternatives`. Never invent options to fill it.',
	].join('\n\n'),
	schema: v.strictObject({
		...senseFields,
		summary: text(
			700,
			'What it is and what sets it apart, in two sentences, three at most. When the note says where the reader saw it, answer that question here.',
		),
		howItWorks: text(
			1600,
			'The mechanism, in two or three short paragraphs separated by blank lines: enough for the reader to explain it to a colleague. Explain each part you name.',
		),
		example: text(
			800,
			'One worked example followed through to its result, with real numbers, events or steps rather than an analogy. For a principle, a real case that can be checked and that shows it happening.',
		),
		code: textOrNull(
			1200,
			'The code or commands of the example, at most 20 lines, when they show it better than words; null otherwise.',
		),
		seenIn: list(
			text(260, 'One use or place, with what it achieved there when a page says so.'),
			{ min: 1, max: 3 },
			'Where it is used and pays off, beyond the example: named cases, and at least one situation from the work the reader is likely to do.',
		),
		tradeoffs: list(
			text(260, 'One cost, limit or common misreading, with when it bites.'),
			{ min: 2, max: 4 },
			'What it costs, where it stops, and the usual misunderstanding of its name or idea when there is one, the most important first.',
		),
		alternatives: alternatives(
			'The current options, each compared with the subject; when the note names several options, those options compared with each other.',
		),
		noAlternatives,
		howToUse: text(
			700,
			'The decision, in a few sentences: when to choose it and when not in the situation the note gives, what would change that, and what to do first. For an idea: how to apply it.',
		),
		sources: citedSources(10),
		uncertain,
	}),
} as const satisfies Level
