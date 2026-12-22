// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

export const SITE_ORIGIN = 'https://mrstnr21.github.io'

export const BASE = '/stockpot'

export const REPOSITORY_URL = 'https://github.com/MrStnr21/stockpot'

export const SITE_URL = `${SITE_ORIGIN}${BASE}/`

// This summary repeats the README introduction for the home page and the two text indexes.
export const SUMMARY =
	'stockpot is a self-hosted inbox for the unfamiliar terms, words and ideas you run into during the day. Drop them in from your phone or your desktop; overnight, a language model of your choice researches each one, and in the morning you get a short digest of cards to read.'

export const groups = ['Install', 'Run'] as const

interface PageSource {
	path: `docs/${string}.md`
	group: (typeof groups)[number]
	description: string
	label?: string
}

const sources: PageSource[] = [
	{
		path: 'docs/install/docker.md',
		group: 'Install',
		label: 'Docker',
		description: 'Build or pull the container image, update it, and back up its data.',
	},
	{
		path: 'docs/install/macos.md',
		group: 'Install',
		label: 'macOS',
		description: 'Install, update, and run stockpot as a macOS service.',
	},
	{
		path: 'docs/install/tailscale.md',
		group: 'Install',
		label: 'Tailscale',
		description: 'Serve a local instance over HTTPS with Tailscale.',
	},
	{
		path: 'docs/install/shortcut.md',
		group: 'Install',
		label: 'iPhone Shortcut',
		description: 'Pair an iPhone and capture from the share sheet, Siri, or the Action button.',
	},
	{
		path: 'docs/install/mac-quick-action.md',
		group: 'Install',
		label: 'Mac Quick Action',
		description: 'Select text in any Mac app and save it as a note with a hotkey.',
	},
	{
		path: 'docs/install/telegram.md',
		group: 'Install',
		label: 'Telegram bot',
		description: 'Set up a bot to save messages, links, and channel posts as notes.',
	},
	{
		path: 'docs/install/mcp.md',
		group: 'Install',
		label: 'MCP agents',
		description: 'Connect an MCP client to read notes, write cards, and queue research.',
	},
	{
		path: 'docs/install/restore.md',
		group: 'Install',
		label: 'Back up and restore',
		description: 'Find daily backups and restore the SQLite database.',
	},
	{
		path: 'docs/configure.md',
		group: 'Run',
		label: 'Configuration',
		description: 'Set environment variables, sign in, and find logs and metrics.',
	},
	{
		path: 'docs/engines.md',
		group: 'Run',
		description: 'Configure the research engines and route work between them.',
	},
	{
		path: 'docs/privacy.md',
		group: 'Run',
		description: 'See what stockpot stores and what it sends to other services.',
	},
	{
		path: 'docs/security.md',
		group: 'Run',
		label: 'Security',
		description: 'Review security checks and guidance for running an exposed instance.',
	},
	{
		path: 'docs/faq.md',
		group: 'Run',
		label: 'FAQ',
		description: 'Find answers about hosting, models, passwords, backups, and licensing.',
	},
]

export function slugOf(docPath: string): string {
	return docPath.slice('docs/'.length, -'.md'.length)
}

export const pages = sources.map(({ path, group, description, label }) => ({
	path,
	group,
	description,
	label,
	slug: slugOf(path),
}))

export function pageUrl(slug: string): string {
	return `${SITE_URL}${slug}/`
}
