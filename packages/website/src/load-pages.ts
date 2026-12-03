// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { getCollection, render } from 'astro:content'

import { pages } from './site'

async function loadPages() {
	const collection = await getCollection('docs')
	const entries = new Map(collection.map((entry) => [entry.id, entry]))

	return Promise.all(
		pages.map(async ({ path, slug, group, description, label }) => {
			const entry = entries.get(slug)

			if (entry?.body === undefined) {
				throw new Error(`Missing documentation: ${path}`)
			}

			const { Content, headings } = await render(entry)
			const titles = headings.filter(({ depth }) => depth === 1)

			if (titles.length !== 1) {
				throw new Error(`${path}: expected exactly one H1`)
			}

			return {
				path,
				slug,
				group,
				description,
				label,
				title: titles[0].text,
				Content,
				body: entry.body,
			}
		}),
	)
}

let loadedPages: ReturnType<typeof loadPages> | undefined

export async function loadDocumentation(): ReturnType<typeof loadPages> {
	// All static routes share one collection snapshot. In dev let Astro pick up edits to docs/.
	if (import.meta.env.DEV) {
		return loadPages()
	}

	loadedPages ??= loadPages()

	return loadedPages
}
