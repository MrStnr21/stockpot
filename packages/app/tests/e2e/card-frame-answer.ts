// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import type { SeedNote } from './card-frames'

const body = {
	sense: 'SQLite’s write-ahead log mode',
	aliases: ['WAL mode'],
	summary:
		'A write-ahead log (WAL) lets SQLite append a change to a second file instead of editing the database in place, so a write no longer blocks page loads.',
	howItWorks:
		'A commit appends the changed pages to the log.\n\nA reader remembers where the log ended when it started, and a checkpoint later copies the pages back.',
	example: 'A report reads 12 units in stock, a checkout sells 3, and the report still sees 12.',
	code: 'PRAGMA journal_mode = WAL;\nSELECT stock FROM items WHERE id = 42; -- a long comment that has to scroll inside its own box',
	seenIn: ['Web servers with one database file.'],
	tradeoffs: ['Still one writer at a time.', 'Every process has to run on one machine.'],
	alternatives: [
		{
			name: 'PostgreSQL',
			pros: 'Many writers, on many machines.',
			cons: 'A server to run and upgrade.',
			// Longer than a phone is wide, as real store and documentation links are.
			source:
				'https://www.postgresql.org/docs/current/tutorial-arch.html/%D0%B0%D0%BD%D0%B3%D0%BB%D0%B8%D0%B9%D1%81%D0%BA%D0%B8%D0%B9-%D1%8F%D0%B7%D1%8B%D0%BA-%D1%83%D1%87%D0%B8%D1%82%D1%8C-%D1%81%D0%BB%D0%BE%D0%B2%D0%B0',
		},
		{
			name: 'Rollback journal',
			pros: 'One file at rest.',
			cons: 'Readers and the writer block each other.',
			source: null,
		},
	],
	noAlternatives: null,
	howToUse: 'Turn it on for a web server on a local disk, never on a network share.',
}

/** A full first card, as prompt version 4 asks for it; card-frames.ts holds the earlier ones. */
export const answerFrame: SeedNote = {
	key: '16',
	format: 'technology',
	text: 'SQLite WAL',
	context: 'Why a server sets journal_mode to WAL',
	status: 'ready',
	cards: [
		{
			depth: 1,
			engine: 'agent-command',
			body,
			sources: [
				{
					title: 'Write-Ahead Logging',
					url: 'https://sqlite.org/wal.html',
					supports: 'Snapshots and checkpoints',
				},
			],
		},
	],
}

/**
 * The same answer as an engine returns it. It cites no page, so saving it opens no link outside the
 * test.
 */
export const replayedAnswer = {
	...body,
	alternatives: body.alternatives.map(({ name, pros, cons }) => ({
		name,
		pros,
		cons,
		source: null,
	})),
	sources: [],
	uncertain: false,
}
