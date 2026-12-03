// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { groups, pageUrl, SITE_URL, SUMMARY } from './site'

interface ListedPage {
	slug: string
	group: (typeof groups)[number]
	title: string
	description: string
}

interface FullPage {
	slug: string
	markdown: string
}

const introduction = `# stockpot\n\n> ${SUMMARY}`

export function renderLlms(pages: readonly ListedPage[]): string {
	const details = [
		'Each link opens a Markdown copy. Remove `index.md` from its URL to open the HTML page.',
		`Read all pages in [llms-full.txt](${SITE_URL}llms-full.txt).`,
		'The source lives in the repository’s `docs/` directory.',
	].join(' ')

	const sections = groups.map((group) => {
		const entries = pages
			.values()
			.filter((page) => page.group === group)
			.map(
				({ slug, title, description }) => `- [${title}](${pageUrl(slug)}index.md): ${description}`,
			)
			.toArray()

		return [`## ${group}`, '', ...entries].join('\n')
	})

	return `${[introduction, details, ...sections].join('\n\n')}\n`
}

export function renderLlmsFull(pages: readonly FullPage[]): string {
	const sections = pages.map(
		({ slug, markdown }) => `---\n\nSource: ${pageUrl(slug)}\n\n${markdown}`,
	)

	return [introduction, ...sections].join('\n\n')
}
