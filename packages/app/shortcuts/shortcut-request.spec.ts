// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { describe, expect, it } from 'bun:test'
import { parse, string } from 'valibot'

import { array, dict } from './read-plist'
import type { PlistValue } from './render'
import { actionOutput, named, xml } from './shortcut-fixture'

function fieldValues(value: PlistValue | undefined) {
	const fields = dict(dict(value).Value)

	const entries = array(fields.WFDictionaryFieldValueItems).map((item) => {
		const field = dict(item)
		const key = dict(dict(field.WFKey).Value)

		return [
			parse(string(), key.string),
			{ type: field.WFItemType, value: dict(dict(field.WFValue).Value) },
		] as const
	})

	return Object.fromEntries(entries)
}

describe('Shortcut capture requests', () => {
	it('posts the four protocol fields and sends the token only in the Bearer header', () => {
		const request = named('Server response')

		expect(request).toMatchObject({
			WFHTTPMethod: 'POST',
			WFHTTPBodyType: 'File',
			WFRequestVariable: {
				Value: actionOutput('Capture file'),
				WFSerializationType: 'WFTextTokenAttachment',
			},
			WFURL: {
				Value: {
					string: '\uFFFC/api/shortcut',
					attachmentsByRange: { '{0, 1}': actionOutput('Server origin') },
				},
				WFSerializationType: 'WFTextTokenString',
			},
		})
		expect(fieldValues(request.WFHTTPHeaders)).toEqual({
			Authorization: {
				type: 0,
				value: {
					string: 'Bearer \uFFFC',
					attachmentsByRange: { '{7, 1}': actionOutput('Device token') },
				},
			},
			'Content-Type': { type: 0, value: { string: 'application/json', attachmentsByRange: {} } },
		})
		expect(fieldValues(named('Capture dictionary').WFItems)).toEqual({
			v: { type: 3, value: { string: '1', attachmentsByRange: {} } },
			input: {
				type: 0,
				value: {
					string: '\uFFFC',
					attachmentsByRange: { '{0, 1}': actionOutput('Captured text') },
				},
			},
			url: {
				type: 0,
				value: { string: '\uFFFC', attachmentsByRange: { '{0, 1}': actionOutput('URL or null') } },
			},
			step: {
				type: 0,
				value: {
					string: '\uFFFC',
					attachmentsByRange: { '{0, 1}': { Type: 'Variable', VariableName: 'Step' } },
				},
			},
		})

		const tokenId = parse(string(), named('Device token').UUID)

		expect(xml.split(tokenId)).toHaveLength(3)
	})

	it('makes absent protocol values JSON null without changing captured text', () => {
		const normalize = named('Capture JSON')

		const raw = {
			v: 1,
			input: '"step":"null"\n"Please keep my punctuation"',
			url: 'null',
			step: 'null',
		}

		const pattern = parse(string(), normalize.WFReplaceTextFind)
		const replacement = parse(string(), normalize.WFReplaceTextReplace)
		const json = JSON.stringify(raw).replaceAll(new RegExp(pattern, 'gu'), replacement)

		expect(JSON.parse(json)).toEqual({ ...raw, url: null, step: null })
		expect(named('First step').WFTextActionText).toBe('null')
	})
})
