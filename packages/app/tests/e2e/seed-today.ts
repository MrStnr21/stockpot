// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { Database } from 'bun:sqlite'

import { bunCard, bunDeeper, readyFrames, type SeedNote } from './card-frames'

const dayMs = 86_400_000

function technology(text: string, sense: string, summary: string): SeedNote {
	return {
		key: text,
		format: 'technology',
		text,
		context: '',
		status: 'ready',
		cards: [{ depth: 1, body: { ...bunCard, sense, summary } }],
	}
}

function frame(key: string): SeedNote {
	const value = readyFrames.find((note) => note.key === key)

	if (value === undefined) {
		throw new Error(`No card for frame ${key}`)
	}

	return value
}

const feed = [
	{
		...frame('02'),
		cards: [
			{
				depth: 1,
				body: {
					...bunCard,
					summary:
						'Bun is written in Zig and runs JavaScript on JavaScriptCore, the engine from Safari, rather than V8, so it starts and installs fast.',
				},
			},
			{ depth: 2, body: bunDeeper },
		],
	} satisfies SeedNote,
	{
		...technology(
			'blue-green deployment',
			'Releasing by switching between two identical environments',
			'Run the new version beside the old one, then move all traffic over at once; moving it back is the rollback.',
		),
		isPrivate: true,
	},
	frame('04'),
	technology(
		'Kafka',
		'A distributed event log',
		'A distributed log that stores streams of events and lets many services read them, each at its own pace.',
	),
	frame('01'),
	frame('03'),
	technology(
		'SABR',
		'YouTube’s adaptive streaming protocol',
		'YouTube’s newer way to stream video, in which the server chooses the quality of each piece.',
	),
]

const carryOver = ['Bauhaus', 'Zettelkasten', 'to hedge', 'CRDT']

function insertNote(db: Database, note: SeedNote, now: number): number {
	const row = db
		.query<{ id: number }, [string, number, number, string]>(
			`INSERT INTO notes (text, status, is_private, created_at, updated_at, category_id)
		 VALUES (?1, 'ready', ?2, ?3, ?3, (SELECT id FROM categories WHERE format = ?4 ORDER BY id LIMIT 1))
		 RETURNING id`,
		)
		.get(note.text, Number(note.isPrivate === true), now, note.format)

	if (row === null) {
		throw new Error('Could not seed a note')
	}

	for (const card of note.cards ?? []) {
		db.run(
			`INSERT INTO explanations (note_id, format, depth, language, body, sources, engine,
			 prompt_version, created_at, updated_at)
			 VALUES (?1, ?2, ?3, ?4, ?5, '[]', 'gemini', 'v1', ?6, ?6)`,
			[row.id, note.format, card.depth, card.language ?? 'en', JSON.stringify(card.body), now],
		)
	}

	return row.id
}

function seedReasons(db: Database, ids: ReadonlyMap<string, number>, now: number) {
	const bun = ids.get('Bun')
	const idempotency = ids.get('Idempotency')
	const kafka = ids.get('Kafka')

	if (bun !== undefined) {
		const term = db.run("INSERT INTO terms (term, created_at, updated_at) VALUES ('bun', ?1, ?1)", [
			now,
		]).lastInsertRowid

		db.run('UPDATE notes SET term_id = ?1 WHERE id = ?2', [term, bun])
		db.run(
			"INSERT INTO notes (text, term_id, status, created_at, updated_at) VALUES ('Bun', ?1, 'read', ?2, ?2)",
			[term, now - dayMs],
		)
	}

	if (idempotency !== undefined) {
		db.run('UPDATE notes SET expires_at = ?1 WHERE id = ?2', [now + dayMs, idempotency])
	}

	if (kafka !== undefined) {
		db.run(
			`INSERT INTO jobs (kind, payload, priority, run_at, status, attempts, finished_at, created_at, updated_at)
			 VALUES ('research', ?1, 10, ?2, 'done', 1, ?2, ?2, ?2)`,
			[JSON.stringify({ noteId: kafka, now: true }), now],
		)
	}
}

/** Seeds the digest's existing rows and leaves the other ready cards for Read them now. */
export function seedToday(dataDir: string, count = 3, waiting = 2): number {
	const db = new Database(`${dataDir}/stockpot.db`)

	const now = Date.now()

	const day = Temporal.Now.plainDateISO().toString()

	try {
		db.run('PRAGMA busy_timeout = 5000')

		return db.transaction(() => {
			db.run(
				`INSERT INTO settings (key, value, updated_at) VALUES ('digest', json_object('limit', ?1), ?2)
				 ON CONFLICT(key) DO UPDATE SET value = json_set(settings.value, '$.limit', ?1), updated_at = ?2`,
				[Math.max(count, 7), now],
			)
			db.run('INSERT INTO digests (day, created_at) VALUES (?1, ?2) ON CONFLICT(day) DO NOTHING', [
				day,
				now,
			])

			const digest = db
				.query<{ id: number }, [string]>('SELECT id FROM digests WHERE day = ?1')
				.get(day)

			if (digest === null) {
				throw new Error('Could not seed a digest')
			}

			const digestId = digest.id

			const ids = new Map<string, number>()

			for (let position = 0; position < count; position += 1) {
				const note =
					feed[position] ?? technology(`Term ${position + 1}`, bunCard.sense, bunCard.summary)

				const id = insertNote(db, note, now - position)

				ids.set(note.text, id)
				db.run('UPDATE notes SET first_shown_at = ?1 WHERE id = ?2', [now, id])
				db.run('INSERT INTO digest_items (digest_id, note_id, position) VALUES (?1, ?2, ?3)', [
					digestId,
					id,
					position,
				])
			}

			carryOver.slice(0, waiting).forEach((title, index) => {
				insertNote(
					db,
					technology(title, 'A term for tomorrow', 'A card outside the current digest.'),
					now + index,
				)
			})
			seedReasons(db, ids, now)

			return digestId
		})()
	} finally {
		db.close()
	}
}

export function openedAt(dataDir: string, digestId: number): number | null {
	const db = new Database(`${dataDir}/stockpot.db`, { readonly: true })

	try {
		return (
			db
				.query<{ opened_at: number | null }, [number]>(
					'SELECT opened_at FROM digests WHERE id = ?1',
				)
				.get(digestId)?.opened_at ?? null
		)
	} finally {
		db.close()
	}
}

/** What an action on Today or on a card writes, so a spec can show that reading writes nothing. */
export function storedState(dataDir: string): string {
	const db = new Database(`${dataDir}/stockpot.db`, { readonly: true })

	try {
		return JSON.stringify({
			digests: db.query('SELECT * FROM digests ORDER BY id').all(),
			items: db.query('SELECT * FROM digest_items ORDER BY digest_id, note_id').all(),
			notes: db.query('SELECT * FROM notes ORDER BY id').all(),
			jobs: db.query("SELECT * FROM jobs WHERE kind IN ('research', 'deeper') ORDER BY id").all(),
		})
	} finally {
		db.close()
	}
}
