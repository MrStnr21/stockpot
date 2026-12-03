// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import type { APIContext, GetStaticPaths, InferGetStaticPropsType } from 'astro'

import { loadDocumentation } from '../../load-pages'
import { portableMarkdown } from '../../portable-markdown'

export const getStaticPaths = (async () => {
	const pages = await loadDocumentation()

	return pages.map(({ slug, path, body }) => ({ params: { slug }, props: { path, body } }))
}) satisfies GetStaticPaths

export async function GET({
	props,
}: APIContext<InferGetStaticPropsType<typeof getStaticPaths>>): Promise<Response> {
	return new Response(await portableMarkdown(props.path, props.body), {
		headers: { 'Content-Type': 'text/markdown; charset=utf-8' },
	})
}
