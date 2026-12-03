// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { renderLlmsFull } from '../llms'
import { loadDocumentation } from '../load-pages'
import { portableMarkdown } from '../portable-markdown'

export async function GET(): Promise<Response> {
	const pages = await loadDocumentation()

	const bodies = await Promise.all(
		pages.map(async ({ slug, path, body }) => ({
			slug,
			markdown: await portableMarkdown(path, body),
		})),
	)

	return new Response(renderLlmsFull(bodies), {
		headers: { 'Content-Type': 'text/plain; charset=utf-8' },
	})
}
