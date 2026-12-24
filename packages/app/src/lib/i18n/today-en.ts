// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { cardEn } from './card-en'

export const todayEn = {
	title: 'Today',
	emptyTitle: 'Nothing to read today',
	empty:
		'No new cards this morning. Save a word, term or idea today, and it is here tomorrow at {time}.',
	addNote: 'Add a note',
	progressRead: '{read} of {total} read',
	progressCount: '{read} of {total}',
	progressStart: 'About {minutes} min',
	progressLeft: 'About {minutes} min left',
	progressDone: 'Done in {minutes} min',
	minutes: '{minutes} min',
	reasonRepeat: 'Repeat',
	reasonRepeatLevel: 'Repeat · level {level}',
	reasonLeaves: 'Leaves {weekday}',
	reasonResearchNow: 'Research now · not opened',
	private: 'Private',
	draft: 'Draft',
	unsure: 'Unsure',
	readCard: 'Read the card',
	actions: {
		understood: 'Got it',
		deeper: 'Deeper',
		kept: 'Keep',
		dismissed: 'Delete',
	},
	swiping:
		'Swipe right for Got it, left for Keep and Delete. Every swipe is also a button on the card.',
	doneTitle: 'Done today · {count}',
	done: {
		understood: 'Got it',
		deeper: 'Deeper',
		kept: 'Kept',
		dismissed: 'Deleted',
	},
	doneLevel: 'Level {level} tonight',
	undo: 'Undo',
	undoNote: 'Undo {title}',
	tomorrowTitle: '{count} more wait for tomorrow',
	tomorrowWithTerms: '{count} more wait for tomorrow: {terms}.',
	tomorrowRule: 'The limit is {limit} a day. Tomorrow repeats go first, then new notes.',
	readMore: 'Read them now',
	allReadTitle: 'All read',
	allReadCards: {
		one: '{count} card this morning.',
		few: '{count} cards this morning.',
		many: '{count} cards this morning.',
		other: '{count} cards this morning.',
	},
	allReadDeeper: {
		one: '{terms} goes deeper tonight.',
		few: '{terms} go deeper tonight.',
		many: '{terms} go deeper tonight.',
		other: '{terms} go deeper tonight.',
	},
	toasts: {
		failed: 'Could not save that. Try again.',
		unavailable: cardEn.jobsUnavailableToast,
		missing: 'That note is gone.',
		moreFailed: 'Could not add more cards. Try again.',
	},
	keysTitle: 'Keys',
	keysMove: 'Move between cards',
	offlineTitle: 'Server out of reach.',
	offlineBody: 'You can read the saved cards. Actions are available when the server is back.',
} as const
