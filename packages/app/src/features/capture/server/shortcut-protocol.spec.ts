// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { describe, expect, it } from 'bun:test'

import { shortcutSaved } from './shortcut'
import { parseShortcutStep, shortcutCapture } from './shortcut-protocol'

function captured(input = 'Kafka', url: string | null = null) {
	const capture = shortcutCapture(input, url)

	if (capture === null) {
		throw new Error('Expected a usable capture')
	}

	return capture
}

describe('Shortcut input and steps', () => {
	it('splits a long selection and tells the owner how much was kept', () => {
		const input = 'x'.repeat(5100)
		const capture = captured(`  ${input}  `)

		expect(capture).toEqual({
			text: 'x'.repeat(1000),
			context: 'x'.repeat(4000),
			url: null,
			source: 'shortcut',
			truncated: true,
		})
		expect(shortcutSaved(capture, 'Technology', 'saved')).toEqual({
			v: 1,
			kind: 'done',
			title: `Saved: ${'x'.repeat(40)}…`,
			body: 'Technology · in tomorrow’s digest\nKept the first 5,000 characters',
		})
	})

	it('accepts the first step sent as text and keeps literal null capture text', () => {
		expect(parseShortcutStep('null')).toBeNull()
		expect(captured('null', 'null')).toMatchObject({ text: 'null', url: null })
	})

	it('moves a full surrogate pair to context when the split would cut it in half', () => {
		const text = 'x'.repeat(999)
		const context = `🌱${'y'.repeat(3997)}`
		const capture = captured(`${text}${context}🌱`)

		expect(capture).toMatchObject({ text, context, truncated: true })
	})

	it('keeps a URL-only capture and leaves a non-web URL as plain input', () => {
		const url = 'https://example.test'
		const plain = 'mailto:team@example.test'

		expect(captured('', url)).toMatchObject({ text: url, url, context: null })
		expect(captured(url, url)).toMatchObject({ text: url, url, context: null })
		expect(captured(plain, plain)).toMatchObject({ text: plain, url: null })
		expect(shortcutCapture('  ', plain)).toBeNull()
		expect(shortcutCapture('x'.repeat(12_001), null)).toBeNull()
	})

	it.each([
		'',
		'menu:save:',
		'menu:move:1',
		'menu:save:1..2',
		'all:research:1',
		'save:save:1.2',
		'save:private:1:2',
		'repeat:0',
		'repeat:01',
		'open:9999999999999999',
		'open:1\n',
		`menu:save:${'1.'.repeat(60)}1`,
	])('rejects malformed step %j', (step) => {
		expect(parseShortcutStep(step)).toBeUndefined()
	})

	it('parses the five kinds of step', () => {
		expect([
			parseShortcutStep(null),
			parseShortcutStep('menu:save:12.3.7'),
			parseShortcutStep('all:private'),
			parseShortcutStep('save:research:7'),
			parseShortcutStep('repeat:12'),
			parseShortcutStep('open:8'),
		]).toEqual([
			null,
			{ kind: 'menu', mode: 'save', ids: [12, 3, 7] },
			{ kind: 'all', mode: 'private' },
			{ kind: 'save', mode: 'research', id: 7 },
			{ kind: 'repeat', id: 12 },
			{ kind: 'open', id: 8 },
		])
	})
})
