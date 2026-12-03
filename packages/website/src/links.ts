// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { file } from 'bun'
import { posix } from 'node:path'

import { BASE, pages, REPOSITORY_URL, SITE_ORIGIN } from './site'

// Astro and the workspace tests run from packages/website, including the bundled prerenderer.
export const repositoryRoot = posix.resolve('../..')

const slugs = new Map<string, string>(pages.map(({ path, slug }) => [path, slug]))

const externalLink = /^(?:https?|mailto):/iu

export function checkImage(sourcePath: string, src: string): void {
	if (!/^https?:/iu.test(src)) {
		throw new Error(`${sourcePath}: image must use an absolute HTTP(S) URL: ${src}`)
	}
}

export async function resolveLink(
	sourcePath: string,
	href: string,
	mode: 'html' | 'markdown',
): Promise<string> {
	if (externalLink.test(href) || (href.startsWith('#') && mode === 'html')) {
		return href
	}

	const [path = ''] = href.split(/[?#]/u, 1)
	const tail = href.slice(path.length)

	if (/^(?:[a-z][\w+.-]*:|\/\/)/iu.test(path)) {
		throw new Error(`${sourcePath}: unsupported link: ${href}`)
	}

	const decoded = decodeURIComponent(path)

	const target = decoded.startsWith('/')
		? posix.normalize(decoded.slice(1))
		: posix.join(posix.dirname(sourcePath), decoded || posix.basename(sourcePath))

	const normalized = target.replace(/(?<=.)\/$/u, '')

	if (normalized === '..' || normalized.startsWith('../') || posix.isAbsolute(normalized)) {
		throw new Error(`${sourcePath}: link points outside the repository: ${href}`)
	}

	const slug = slugs.get(normalized)

	if (slug !== undefined) {
		const page = `${BASE}/${slug}/${tail}`

		return mode === 'html' ? page : `${SITE_ORIGIN}${page}`
	}

	if (normalized === '.') {
		return `${REPOSITORY_URL}/tree/main${tail}`
	}

	const stat = await file(posix.join(repositoryRoot, normalized))
		.stat()
		.catch(() => null)

	const branch = stat?.isDirectory() === true ? 'tree' : 'blob'

	const encoded = normalized
		.split('/')
		.map((segment) => encodeURIComponent(segment))
		.join('/')

	return `${REPOSITORY_URL}/${branch}/main/${encoded}${tail}`
}
