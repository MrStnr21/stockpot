// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

/** The integrations page's strings, in English: mounted as `integrations` in `settings-en.ts`. */
export const integrationsEn = {
	title: 'Integrations',
	intro: 'All optional. Each stays off until you set it up.',
	none: 'None yet',
	notAvailable: 'Not available yet',
	howToSetUp: 'How to set it up',
	telegramStatus: { off: 'Not set up', setup: 'Setup mode', configured: 'Configured' },
	needsToken: 'Needs a device token',
	mcpAvailable: 'Available',
	notion: 'Notion',
	notionText: 'Adds English cards to your phrase page, under the heading for their difficulty.',
	telegram: 'Telegram bot',
	telegramText: 'Forward a message to your own bot and it becomes a note, with its link.',
	mcp: 'MCP server',
	mcpText: 'Lets an MCP client on your Mac read notes and write cards back, with a device token.',
	quickAction: 'Mac Quick Action',
	quickActionAvailable: 'Available',
	quickActionText: 'Select text in any app on the Mac and press a hotkey to save it.',
} as const
