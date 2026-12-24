// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

/*
 * A stand-in for the agent command in end-to-end tests: it reads the prompt on stdin and suggests
 * Technology for every note. Other tasks fail by default, report a sign-in failure with `--signed-out`,
 * never answer with `--hold`, keeping the job runner busy until the server stops it, or replay a
 * stored first card with `--replay`.
 */
import { argv, stdin, stdout, write } from 'bun'

import { replayedAnswer } from './card-frame-answer'

const prompt = await stdin.text()

const technology = /^- (?<id>\d+): Technology(?:,|$)/mu.exec(prompt)?.groups?.id

const isSuggestion = prompt.includes('Suggest categories')

if (!isSuggestion && argv.includes('--signed-out')) {
	await write(stdout, JSON.stringify({ error: { kind: 'auth' } }))
} else if (!isSuggestion && argv.includes('--replay')) {
	await write(stdout, JSON.stringify({ structured_output: replayedAnswer }))
} else if (!isSuggestion && argv.includes('--hold')) {
	// The server's stop interrupts the process group, which ends this timer with the process.
	setInterval(() => {
		// Nothing to do: the timer only keeps the process alive.
	}, 60_000)
} else {
	if (!isSuggestion || technology === undefined) {
		// The engine reads an uncaught error's exit status 1 as a failed run.
		throw new Error('The fake agent only suggests categories, and needs a Technology category.')
	}

	const answer = { categories: [technology], senses: [], language: 'en' }

	await write(stdout, JSON.stringify({ structured_output: answer }))
}
