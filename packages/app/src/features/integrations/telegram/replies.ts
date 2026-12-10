// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import type { ReplyMarkup, SendMessage } from './api'
import type { CaptureResult, CategoryChoice, CategoryResult, TelegramCategory } from './ports'

export const help = 'Send text or a link, or forward a message to save it in stockpot.'

export const nothingSaved = 'Nothing saved: send text or a link.'

export function setupReply(userId: number): string {
	return `Your Telegram user id is ${userId}. Add it to STOCKPOT_TELEGRAM_ALLOWED_USERS and restart stockpot.`
}

const callbackPattern = /^c:(?<update>[1-9]\d{0,15}):(?<category>[1-9]\d{0,14})$/u

export function readCategoryChoice(
	data: string | undefined,
): Omit<CategoryChoice, 'userId'> | null {
	const match = data === undefined || data.length > 34 ? null : callbackPattern.exec(data)

	if (match?.groups === undefined || match[0] !== data) {
		return null
	}

	const [updateId, categoryId] = [Number(match.groups.update), Number(match.groups.category)]

	return Number.isSafeInteger(updateId) ? { updateId, categoryId } : null
}

function keyboard(
	updateId: number,
	categories: readonly TelegramCategory[],
	preferred: number | null,
): ReplyMarkup {
	const first = categories.find(({ id }) => id === preferred)
	const ordered = first ? [first, ...categories.filter(({ id }) => id !== preferred)] : categories

	const buttons = ordered
		.slice(0, 8)
		.map(({ id, name }) => ({ text: name, callback_data: `c:${updateId}:${id}` }))

	const rows = []

	for (let index = 0; index < buttons.length; index += 2) {
		rows.push(buttons.slice(index, index + 2))
	}

	return { inline_keyboard: rows }
}

export function captureReply(
	updateId: number,
	result: CaptureResult,
	fallbackTruncated: boolean,
): Pick<SendMessage, 'text' | 'reply_markup'> {
	if (result.outcome === 'duplicate') {
		return { text: 'Already saved.' }
	}

	if (result.outcome !== 'created') {
		return { text: 'Added to an existing note.' }
	}

	if (result.categories.length === 0) {
		return { text: 'Saved.' }
	}

	return {
		text:
			(result.truncated ?? fallbackTruncated)
				? 'Saved; the end was cut. Pick a category:'
				: 'Saved. Pick a category:',
		reply_markup: keyboard(updateId, result.categories, result.preferred),
	}
}

const categoryFailure = {
	expired: 'This button has expired.',
	note_deleted: 'This note was deleted.',
	category_deleted: 'That category no longer exists.',
} satisfies Record<Exclude<CategoryResult['outcome'], 'saved'>, string>

export function categoryReply(result: CategoryResult | null): string {
	if (result === null) {
		return 'This button no longer works.'
	}

	return result.outcome === 'saved' ? `Saved as ${result.name}.` : categoryFailure[result.outcome]
}
