// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { config, type Config } from '#/server/config'

/**
 * How far the Telegram bot's environment is set up. `setup` is a token without allowed users: the
 * bot only tells senders their own id.
 */
export type TelegramStatus = 'off' | 'setup' | 'configured'

/** Only the status leaves this function, never the token or the allowed ids. */
export function telegramStatus({
	telegramBotToken,
	telegramAllowedUsers,
}: Pick<Config, 'telegramBotToken' | 'telegramAllowedUsers'> = config): TelegramStatus {
	if (telegramBotToken === null) {
		return 'off'
	}

	return telegramAllowedUsers.length === 0 ? 'setup' : 'configured'
}
