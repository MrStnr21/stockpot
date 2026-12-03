// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { describe, expect, it } from 'bun:test'

import { renderLlms, renderLlmsFull } from './llms'
import { SUMMARY } from './site'

const guide = {
	slug: 'install/guide',
	title: 'Install',
	group: 'Install' as const,
	description: 'Install from source.',
}

const settings = {
	slug: 'settings',
	title: 'Settings',
	group: 'Run' as const,
	description: 'Configure the instance.',
}

describe('llms text', () => {
	it('lists Markdown URLs and descriptions in group order', () => {
		const text = renderLlms([settings, guide])

		expect(text.startsWith(`# stockpot\n\n> ${SUMMARY}\n`)).toBe(true)
		expect(text).toContain(
			[
				'## Install',
				'',
				'- [Install](https://mrstnr21.github.io/stockpot/install/guide/index.md): Install from source.',
				'',
				'## Run',
				'',
				'- [Settings](https://mrstnr21.github.io/stockpot/settings/index.md): Configure the instance.',
			].join('\n'),
		)
	})

	it('prefaces every unmodified Markdown body with its HTML source URL', () => {
		const result = renderLlmsFull([
			{ slug: guide.slug, markdown: '# Install\n' },
			{ slug: settings.slug, markdown: '# Settings\n\nExample.\n' },
		])

		expect(result).toBe(
			`# stockpot\n\n> ${SUMMARY}\n\n` +
				'---\n\nSource: https://mrstnr21.github.io/stockpot/install/guide/\n\n# Install\n\n\n' +
				'---\n\nSource: https://mrstnr21.github.io/stockpot/settings/\n\n# Settings\n\nExample.\n',
		)
	})
})
