// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { describe, expect, it } from 'bun:test'

import { findDistProblems } from './check-dist'

const site = 'https://mrstnr21.github.io/stockpot/'

const entry = `- [Guide](${site}guide/index.md): Install from source.`

function builtFiles() {
	return new Map([
		[
			'index.html',
			'<a href="/stockpot/guide/#setup">Setup</a><link href="/stockpot/site.css" rel="stylesheet">',
		],
		['404.html', '<a href="/stockpot/">Home</a>'],
		[
			'guide/index.html',
			'<link rel="alternate" type="text/markdown" href="index.md">' +
				'<h1 id="setup">Setup</h1><a href="#setup">Setup</a>' +
				'<a href="mailto:docs@example.com">Mail</a><img src="https://example.com/guide.png">',
		],
		['guide/index.md', '# Setup\n'],
		['llms.txt', `# stockpot\n\n[Full](${site}llms-full.txt)\n\n## Install\n\n${entry}\n`],
		['llms-full.txt', `# stockpot\n\n---\n\nSource: ${site}guide/\n\n# Setup\n`],
		['site.css', 'body { background-image: url("/stockpot/texture.png") }'],
		['texture.png', ''],
	])
}

describe('findDistProblems', () => {
	it('accepts a complete build', () => {
		expect(findDistProblems(builtFiles())).toEqual([])
	})

	it('detects a page built without a Markdown copy or list entries', () => {
		const files = builtFiles()
		files.set('extra/index.html', '<h1>Extra</h1>')

		expect(findDistProblems(files)).toEqual([
			'extra/index.html: missing Markdown copy extra/index.md',
			`llms.txt: missing page: ${site}extra/index.md`,
			`llms-full.txt: missing page: ${site}extra/`,
		])
	})

	it('detects a missing Markdown copy even if both lists contain the page', () => {
		const files = builtFiles()
		files.delete('guide/index.md')

		expect(findDistProblems(files)).toContain(
			'guide/index.html: missing Markdown copy guide/index.md',
		)
	})

	it('detects missing and extra Markdown list entries', () => {
		const files = builtFiles()
		files.set('llms.txt', `# stockpot\n\n## Install\n\n- [Extra](${site}extra.md): Extra.\n`)
		files.set('extra.md', '# Extra')

		expect(findDistProblems(files)).toEqual([
			`llms.txt: unexpected page: ${site}extra.md`,
			`llms.txt: missing page: ${site}guide/index.md`,
		])
	})

	it('detects a duplicate and a dead link in the index', () => {
		const files = builtFiles()
		files.set('llms.txt', `${entry}\n${entry}\n\n[Full](${site}missing.txt)\n`)

		expect(findDistProblems(files)).toEqual([
			`llms.txt: link has no built file: ${site}missing.txt`,
			`llms.txt: duplicate URL ${site}guide/index.md`,
		])
	})

	it('detects invalid and missing Source lines', () => {
		const files = builtFiles()
		files.set('llms-full.txt', `# stockpot\n\n---\n\nSource: ${site}missing/\n\n# Missing\n`)

		expect(findDistProblems(files)).toEqual([
			`llms-full.txt: URL has no built file: ${site}missing/`,
			`llms-full.txt: unexpected page: ${site}missing/`,
			`llms-full.txt: missing page: ${site}guide/`,
		])
	})

	it('detects broken HTML and CSS URLs and script elements', () => {
		const files = builtFiles()
		files.set(
			'index.html',
			'<a href="guide.md">Relative</a><a href="/guide/">Base</a>' +
				'<a href="/stockpot/missing/">Missing</a><a href="/stockpot/guide/#absent">Heading</a>' +
				'<a href="#local">Local</a><script src="/stockpot/site.js"></script>',
		)
		files.delete('texture.png')

		expect(findDistProblems(files)).toEqual([
			'site.css: CSS URL has no built file: /stockpot/texture.png',
			'index.html: contains a <script> element',
			'index.html: link must start with /stockpot/, #, or an external scheme: guide.md',
			'index.html: link must start with /stockpot/, #, or an external scheme: /guide/',
			'index.html: link has no built file: /stockpot/missing/',
			'index.html: link has no heading or id #absent in guide/index.html: /stockpot/guide/#absent',
			'index.html: link has no heading or id #local in index.html: #local',
			'index.html: link has no built file: /stockpot/site.js',
		])
	})
})
