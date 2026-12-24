// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { answerLevel } from './answer'
import { deeperLevel, handsOnLevel, type Format } from './common'

/** A product, model or method in a crowded field, or a choice between several. */
export const comparison = {
	task: 'explain',
	instructions: [
		'Explain a product, model, tool or method in a fast-moving field, so that the reader understands it first and can then place it among its alternatives.',
		'When the note names several options or a whole field rather than one subject, compare the options with each other, evenly: they are the rows of `alternatives`, and outsiders only fill what is left. Open with a recommendation for the situation the note gives. Under `howItWorks`, say what the options share, what really differs and what decides whether one fits, such as a rule for working out the memory it needs. When the note names a whole field, also say which well-known option is made for another situation.',
	].join('\n\n'),
	levels: { 1: answerLevel, 2: deeperLevel, 3: handsOnLevel },
} as const satisfies Format
