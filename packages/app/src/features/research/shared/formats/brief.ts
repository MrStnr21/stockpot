// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import * as v from 'valibot'

import {
	alternatives,
	alternativesRules,
	answerRules,
	citedSources,
	noAlternatives,
} from './answer'
import { deeperLevel, handsOnLevel, senseFields, text, uncertain, type Format } from './common'

/** Anything that fits no other format: a short explanation with links. */
export const brief = {
	task: 'explain',
	instructions: 'Explain the note briefly, with links to read more.',
	levels: {
		1: {
			isDated: true,
			instructions: [
				'This is the first card about the term: something to read in a minute or two on a phone.',
				answerRules,
				alternativesRules('alternatives'),
				'That is only for a product, a tool, a technology or a method. For anything else, such as a person, a place, an event or an idea, leave the list empty and `noAlternatives` null.',
			].join('\n\n'),
			schema: v.strictObject({
				...senseFields,
				explanation: text(
					1200,
					'What it is, how it works or came about, and why it matters, in one or two short paragraphs with one concrete example.',
				),
				alternatives: alternatives('Current options to choose instead; usually empty.'),
				noAlternatives,
				sources: citedSources(5),
				uncertain,
			}),
		},
		2: deeperLevel,
		3: handsOnLevel,
	},
} as const satisfies Format
