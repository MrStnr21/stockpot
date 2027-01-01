// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

/** Where the agent command is set up: it comes only from the server's environment, never from a page. */
export const agentCommandGuideUrl =
	'https://github.com/MrStnr21/stockpot/blob/main/docs/engines.md#the-agent-command'

/** Where the owner makes a Gemini key. */
export const geminiKeyUrl = 'https://aistudio.google.com/apikey'

/** How to install the Mac Quick Action and pair it with a device token. */
export const quickActionGuideUrl =
	'https://github.com/MrStnr21/stockpot/blob/main/docs/install/mac-quick-action.md'

/**
 * The Shortcut's generic iCloud install link, with an empty setup code; `null` hides pairing. It was
 * signed from `add-to-stockpot.shortcut.plist` at commit 209a25b2973426af38033a73f15208c6460c15a1
 * (the file last changed in a58c43ba356886490994910e7206e4b2a89994ec). Publish again after each plist
 * change, as packages/app/shortcuts/README.md describes.
 */
export const shortcutInstallUrl: string | null =
	'https://www.icloud.com/shortcuts/52cee671ddff46ed81ef23b0840434f8'
