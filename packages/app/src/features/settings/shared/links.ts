// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

/** Where the agent command is set up: it comes only from the server's environment, never from a page. */
export const agentCommandGuideUrl =
	'https://github.com/MrStnr21/stockpot/blob/main/docs/engines.md#the-agent-command'

/** Where the owner makes a Gemini key. */
export const geminiKeyUrl = 'https://aistudio.google.com/apikey'

/** How to set up the Telegram bot: its token and allowed users come only from the server's environment. */
export const telegramGuideUrl =
	'https://github.com/MrStnr21/stockpot/blob/main/docs/install/telegram.md'

/** How to connect an MCP client with a device token. */
export const mcpGuideUrl = 'https://github.com/MrStnr21/stockpot/blob/main/docs/install/mcp.md'

/** How to install the Mac Quick Action and pair it with a device token. */
export const quickActionGuideUrl =
	'https://github.com/MrStnr21/stockpot/blob/main/docs/install/mac-quick-action.md'

/** The Shortcut's install link: `null` until CAP-5 (#32) publishes the Shortcut and its token hand-off. */
export const shortcutInstallUrl: string | null = null
