// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { answerLevel } from './answer'
import { deeperLevel, handsOnLevel, type Format } from './common'

/** A technology or technical term: a library, a protocol, a tool, a piece of jargon. */
export const technology = {
	task: 'explain',
	instructions:
		'Explain a technology or technical term to a software developer who met it in passing and wants to know whether it matters to them.',
	levels: { 1: answerLevel, 2: deeperLevel, 3: handsOnLevel },
} as const satisfies Format
