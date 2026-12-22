// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { describe, expect, it } from 'bun:test'

import { portableMarkdown } from './portable-markdown'

describe('portableMarkdown', () => {
	it('edits only the destination of inline links and reference definitions', async () => {
		const md = [
			'# Setup',
			'',
			'📖 [restore.md](<restore.md> "restore.md") and [read][restore].',
			'',
			'[restore]: restore.md#the-daily-backup',
			'',
			'| Backup |',
			'| --- |',
			'| [Setup](#setup) |',
			'',
		].join('\n')

		expect(await portableMarkdown('docs/install/docker.md', md)).toBe(
			md
				.replace('<restore.md>', '<https://mrstnr21.github.io/stockpot/install/restore/>')
				.replace(
					': restore.md#the-daily-backup',
					': https://mrstnr21.github.io/stockpot/install/restore/#the-daily-backup',
				)
				.replace('](#setup)', '](https://mrstnr21.github.io/stockpot/install/docker/#setup)'),
		)
	})

	it('leaves code, comments and external destinations alone', async () => {
		const md = [
			'`[link](restore.md)`',
			'',
			'~~~md',
			'[link](restore.md)',
			'~~~',
			'',
			'<!-- [link](restore.md) -->',
			'',
			'[link](https://example.com) and ![image](https://example.com/image.png)',
		].join('\n')

		expect(await portableMarkdown('docs/install/docker.md', md)).toBe(md)
	})

	it('rejects a relative image', async () => {
		await expect(portableMarkdown('docs/faq.md', '![Example](image.png)')).rejects.toThrow(
			'image.png',
		)
	})

	it('fails when the parsed URL cannot be located verbatim', async () => {
		await expect(portableMarkdown('docs/faq.md', String.raw`[Example](a\(b\).md)`)).rejects.toThrow(
			'cannot locate the Markdown destination',
		)
	})
})
