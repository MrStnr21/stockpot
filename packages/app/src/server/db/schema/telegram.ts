// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { index, integer, sqliteTable } from 'drizzle-orm/sqlite-core'

import { createdAt } from './columns'
import { notes } from './notes'

/** The bot's deduplication state and the note a category callback can act on. */
export const telegramUpdates = sqliteTable(
	'telegram_updates',
	{
		updateId: integer('update_id').primaryKey(),
		userId: integer('user_id').notNull(),
		noteId: integer('note_id').references(() => notes.id, { onDelete: 'set null' }),
		merged: integer('merged', { mode: 'boolean' }).notNull(),
		createdAt,
	},
	(table) => [index('telegram_updates_created_at_idx').on(table.createdAt)],
)
