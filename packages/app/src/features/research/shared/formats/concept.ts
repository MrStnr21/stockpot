// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { answerLevel } from './answer'
import { deeperLevel, handsOnLevel, type Format } from './common'

/** An idea from any field: a principle, a pattern, a law, a theory. */
export const concept = {
	task: 'explain',
	instructions:
		'Explain a concept so that the reader can recognise it and use it, without assuming they know the field it comes from. For a law or a principle, quote its best-known wording and say who wrote it and who had the idea, which are often two people. When it is a technique or a property that people build in, explain what each side has to do and store, and the step that breaks it when it is left out; other ways to reach the same goal are its alternatives.',
	levels: { 1: answerLevel, 2: deeperLevel, 3: handsOnLevel },
} as const satisfies Format
