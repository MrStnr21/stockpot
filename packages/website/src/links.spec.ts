// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { describe, expect, it } from 'bun:test'

import { resolveLink } from './links'

describe('resolveLink', () => {
	it.each([
		['../configure.md#environment-variables', '/stockpot/configure/#environment-variables'],
		['/docs/engines.md#output-1', '/stockpot/engines/#output-1'],
		['restore.md?from=docker#restore', '/stockpot/install/restore/?from=docker#restore'],
		['#update', '#update'],
		['https://example.com/docs', 'https://example.com/docs'],
		['mailto:docs@example.com', 'mailto:docs@example.com'],
	])('resolves %s in HTML', async (href, expected) => {
		expect(await resolveLink('docs/install/docker.md', href, 'html')).toBe(expected)
	})

	it.each([
		['#update', 'https://mrstnr21.github.io/stockpot/install/docker/#update'],
		['macos.md', 'https://mrstnr21.github.io/stockpot/install/macos/'],
		['../../SECURITY.md', 'https://github.com/MrStnr21/stockpot/blob/main/SECURITY.md'],
		['/docs/', 'https://github.com/MrStnr21/stockpot/tree/main/docs'],
		['/', 'https://github.com/MrStnr21/stockpot/tree/main'],
	])('resolves %s in portable Markdown', async (href, expected) => {
		expect(await resolveLink('docs/install/docker.md', href, 'markdown')).toBe(expected)
	})

	it.each(['../../../outside.md', '/%2e%2e/outside.md', '//example.com/path'])(
		'rejects an ambiguous or outside path %s',
		async (href) => {
			await expect(resolveLink('docs/install/docker.md', href, 'html')).rejects.toThrow(href)
		},
	)
})
