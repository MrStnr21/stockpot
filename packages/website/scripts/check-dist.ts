// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { file, Glob, stderr, stdout, write } from 'bun'
import { posix } from 'node:path'

import { BASE, SITE_ORIGIN } from '../src/site'

function readHtml(html: string) {
	const ids = new Set<string>()
	const links: { value: string; markdownAlternate: boolean }[] = []
	let hasScript = false

	new HTMLRewriter()
		.on('*', {
			element(element) {
				const id = element.getAttribute('id')

				if (id !== null) {
					ids.add(id)
				}

				if (element.tagName === 'script') {
					hasScript = true
				}

				for (const attribute of ['href', 'src']) {
					const value = element.getAttribute(attribute)

					if (value !== null) {
						const markdownAlternate =
							attribute === 'href' &&
							element.tagName === 'link' &&
							element.getAttribute('rel') === 'alternate' &&
							element.getAttribute('type') === 'text/markdown'

						links.push({ value, markdownAlternate })
					}
				}
			},
		})
		.transform(html)

	return { ids, links, hasScript }
}

function distTarget(path: string, files: ReadonlyMap<string, string>) {
	if (!path.startsWith(`${BASE}/`)) {
		return null
	}

	const relative = decoded(path.slice(BASE.length + 1))

	if (files.has(relative)) {
		return relative
	}

	const index = relative === '' ? 'index.html' : `${relative.replace(/\/$/u, '')}/index.html`

	return files.has(index) ? index : null
}

function decoded(value: string) {
	try {
		return decodeURIComponent(value)
	} catch {
		return value
	}
}

function hasBuiltUrl(url: string, files: ReadonlyMap<string, string>) {
	return (
		url.startsWith(`${SITE_ORIGIN}${BASE}/`) && distTarget(new URL(url).pathname, files) !== null
	)
}

function checkListing(label: string, urls: readonly string[], expected: ReadonlySet<string>) {
	const problems: string[] = []
	const seen = new Set<string>()

	for (const url of urls) {
		if (seen.has(url)) {
			problems.push(`${label}: duplicate URL ${url}`)
		}

		seen.add(url)

		if (!expected.has(url)) {
			problems.push(`${label}: unexpected page: ${url}`)
		}
	}

	for (const url of expected) {
		if (!seen.has(url)) {
			problems.push(`${label}: missing page: ${url}`)
		}
	}

	return problems
}

function checkLlmsFiles(files: ReadonlyMap<string, string>, pagePaths: readonly string[]) {
	const problems: string[] = []

	const pageUrls = pagePaths.map(
		(path) => `${SITE_ORIGIN}${BASE}/${path.slice(0, -'index.html'.length)}`,
	)

	const copies = new Set(pageUrls.map((url) => `${url}index.md`))
	const llms = files.get('llms.txt') ?? ''

	const entries = [...llms.matchAll(/^- \[[^\n]*?\]\((?<url>[^\s)]+)\):/gmu)].map(
		(match) => match.groups?.url ?? '',
	)

	const full = files.get('llms-full.txt') ?? ''

	const sources = [...full.matchAll(/^---\n\nSource: (?<url>\S+)$/gmu)].map(
		(match) => match.groups?.url ?? '',
	)

	for (const path of pagePaths) {
		const copy = path.replace(/\.html$/u, '.md')

		if (!files.has(copy)) {
			problems.push(`${path}: missing Markdown copy ${copy}`)
		}
	}

	for (const match of llms.matchAll(/\]\((?<url>[^\s)]+)\)/gu)) {
		const url = match.groups?.url ?? ''

		if (!hasBuiltUrl(url, files)) {
			problems.push(`llms.txt: link has no built file: ${url}`)
		}
	}

	for (const url of sources) {
		if (!hasBuiltUrl(url, files)) {
			problems.push(`llms-full.txt: URL has no built file: ${url}`)
		}
	}

	return [
		...problems,
		...checkListing('llms.txt', entries, copies),
		...checkListing('llms-full.txt', sources, new Set(pageUrls)),
	]
}

function htmlLinkProblem(
	value: string,
	source: string,
	dist: {
		files: ReadonlyMap<string, string>
		html: ReadonlyMap<string, ReturnType<typeof readHtml>>
	},
) {
	if (/^(?:https?|mailto):/iu.test(value)) {
		return null
	}

	if (!value.startsWith('#') && !value.startsWith(`${BASE}/`)) {
		return `link must start with ${BASE}/, #, or an external scheme: ${value}`
	}

	const url = new URL(value, SITE_ORIGIN)
	const target = value.startsWith('#') ? source : distTarget(url.pathname, dist.files)

	if (target === null) {
		return `link has no built file: ${value}`
	}

	const id = decoded(url.hash.slice(1))

	if (id !== '' && dist.html.get(target)?.ids.has(id) !== true) {
		return `link has no heading or id #${id} in ${target}: ${value}`
	}

	return null
}

export function findDistProblems(files: ReadonlyMap<string, string>): string[] {
	const problems: string[] = []
	const html = new Map<string, ReturnType<typeof readHtml>>()

	for (const name of ['index.html', '404.html', 'llms.txt', 'llms-full.txt']) {
		if (!files.has(name)) {
			problems.push(`Missing ${name}`)
		}
	}

	for (const [path, body] of files) {
		if (path.endsWith('.html')) {
			html.set(path, readHtml(body))
		}

		if (path.endsWith('.css')) {
			for (const match of body.matchAll(/url\(\s*["']?(?<url>\/[^\s"')]+)/giu)) {
				const url = match.groups?.url ?? ''

				if (distTarget(new URL(url, SITE_ORIGIN).pathname, files) === null) {
					problems.push(`${path}: CSS URL has no built file: ${url}`)
				}
			}
		}
	}

	const dist = { files, html }

	for (const [path, { links, hasScript }] of html) {
		if (hasScript) {
			problems.push(`${path}: contains a <script> element`)
		}

		for (const { value, markdownAlternate } of links) {
			// Only the Markdown alternate is deliberately relative to its sibling HTML page.
			const link =
				markdownAlternate && value === 'index.md'
					? `${BASE}/${posix.join(posix.dirname(path), value)}`
					: value

			const problem = htmlLinkProblem(link, path, dist)

			if (problem !== null) {
				problems.push(`${path}: ${problem}`)
			}
		}
	}

	const documentation = [...html.keys()].filter((path) => path.endsWith('/index.html'))

	return [...problems, ...checkLlmsFiles(files, documentation)]
}

async function main() {
	const dist = posix.join(import.meta.dir, '../dist')
	const files = new Map<string, string>()

	for await (const path of new Glob('**/*').scan(dist)) {
		const body = /\.(?:css|html|txt)$/u.test(path) ? await file(posix.join(dist, path)).text() : ''
		files.set(path, body)
	}

	const problems = findDistProblems(files)

	if (problems.length > 0) {
		await write(stderr, `${problems.join('\n')}\n`)
		process.exit(1)
	}

	await write(stdout, `Documentation output verified (${files.size} files).\n`)
}

if (import.meta.main) {
	await main()
}
