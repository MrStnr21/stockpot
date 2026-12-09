// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { file } from 'bun'
import { describe, expect, it } from 'bun:test'
import { parse, string } from 'valibot'

import { definition } from './definition'
import { array, dict, readPlist } from './read-plist'
import { render, type PlistDictionary, type PlistValue } from './render'

const xml = await file(new URL('add-to-stockpot.shortcut.plist', import.meta.url)).text()

const workflow = readPlist(xml)

const actions = array(workflow.WFWorkflowActions).map((value) => {
	const entry = dict(value)

	return {
		id: parse(string(), entry.WFWorkflowActionIdentifier).replace(/^is\.workflow\.actions\./u, ''),
		parameters: dict(entry.WFWorkflowActionParameters),
	}
})

const ids = actions.map(({ id }) => id)

function named(name: string): PlistDictionary {
	const entry = actions.find(({ parameters }) => parameters.CustomOutputName === name)

	if (entry === undefined) {
		throw new Error(`Missing Shortcut action output ${name}`)
	}

	return entry.parameters
}

function actionOutput(name: string): PlistDictionary {
	return { Type: 'ActionOutput', OutputName: name, OutputUUID: parse(string(), named(name).UUID) }
}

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

describe('Add to stockpot Shortcut', () => {
	it('matches the generated source and asks for an empty setup code on import', () => {
		expect(xml).toBe(render(definition))
		expect(workflow).toMatchObject({
			WFWorkflowName: 'Add to stockpot',
			WFWorkflowTypes: ['ActionExtension'],
			WFWorkflowInputContentItemClasses: [
				'WFStringContentItem',
				'WFURLContentItem',
				'WFSafariWebPageContentItem',
				'WFRichTextContentItem',
			],
			WFWorkflowImportQuestions: [
				{
					ActionIndex: 0,
					Category: 'Parameter',
					DefaultValue: '',
					ParameterKey: 'WFTextActionText',
					Text: 'Setup code',
				},
			],
		})
		expect(actions[0]).toMatchObject({
			id: 'gettext',
			parameters: { CustomOutputName: 'Setup code', WFTextActionText: '' },
		})
	})

	it('validates and splits setup before collecting input and backing it up locally before the request', () => {
		expect(ids.slice(0, 15)).toEqual([
			'gettext',
			'text.match',
			'conditional',
			'notification',
			'exit',
			'conditional',
			'text.split',
			'getitemfromlist',
			'getitemfromlist',
			'text.match',
			'conditional',
			'notification',
			'exit',
			'conditional',
			'detect.text',
		])
		expect(named('Matched setup code').WFMatchTextPattern).toBe(
			String.raw`^https://[^#\s]+#sp1_[A-Za-z0-9_-]+$`,
		)
		expect(named('Setup parts').WFTextCustomSeparator).toBe('#')
		expect(named('Server origin').WFItemSpecifier).toBe('First Item')
		expect(named('Device token').WFItemSpecifier).toBe('Last Item')
		expect(ids.indexOf('detect.link')).toBeLessThan(ids.indexOf('ask'))
		expect(ids.indexOf('ask')).toBeLessThan(ids.indexOf('setclipboard'))
		expect(ids.indexOf('setclipboard')).toBeLessThan(ids.indexOf('repeat.count'))
		expect(ids.indexOf('repeat.count')).toBeLessThan(ids.indexOf('downloadurl'))
		expect(actions.find(({ id }) => id === 'ask')?.parameters).toMatchObject({
			WFInputType: 'Text',
			WFAskActionPrompt: 'What’s the word, term or idea?',
		})
		expect(actions.find(({ id }) => id === 'setclipboard')?.parameters).toEqual({
			WFInput: {
				Value: actionOutput('Clipboard text'),
				WFSerializationType: 'WFTextTokenAttachment',
			},
			WFLocalOnly: true,
		})
	})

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

	it('uses the ordered menu, opaque steps, a cancellation stop and a five-request cap', () => {
		const loop = actions.filter(({ id }) => id === 'repeat.count')
		const group = parse(string(), loop[0]?.parameters.GroupingIdentifier)
		const choice = ids.indexOf('choosefromlist')

		expect(loop.map(({ parameters }) => parameters)).toEqual([
			{ GroupingIdentifier: group, WFControlFlowMode: 0, WFRepeatCount: 5 },
			{ GroupingIdentifier: group, WFControlFlowMode: 2 },
		])
		expect(ids.slice(choice - 2, choice + 8)).toEqual([
			'getvalueforkey',
			'getvalueforkey',
			'choosefromlist',
			'conditional',
			'exit',
			'conditional',
			'getvalueforkey',
			'text.replace',
			'getvalueforkey',
			'setvariable',
		])
		expect(named('Menu items').WFDictionaryKey).toBe('items')
		expect(named('Menu prompt').WFDictionaryKey).toBe('prompt')
		expect(named('Menu steps').WFDictionaryKey).toBe('steps')
		expect(named('Chosen item')).toMatchObject({
			WFInput: { Value: actionOutput('Menu items') },
			WFChooseFromListActionPrompt: {
				Value: { attachmentsByRange: { '{0, 1}': actionOutput('Menu prompt') } },
			},
			WFChooseFromListActionSelectMultiple: false,
		})
		expect(named('Next step')).toMatchObject({
			WFInput: { Value: actionOutput('Menu steps') },
			WFDictionaryKey: { Value: { attachmentsByRange: { '{0, 1}': actionOutput('Menu key') } } },
		})
	})

	it('uses the server banner for done and the board copy for connection and pairing errors', () => {
		const notifications = actions
			.filter(({ id }) => id === 'notification')
			.map(({ parameters }) => parameters)

		const signedOut = {
			WFNotificationActionTitle: 'This device is signed out',
			WFNotificationActionBody: 'Install the Shortcut again from Settings › Devices',
		}

		const unreachable = {
			WFNotificationActionTitle: 'Can’t reach your server',
			WFNotificationActionBody: 'The text is on your clipboard, so nothing is lost',
		}

		expect(notifications).toEqual([
			signedOut,
			signedOut,
			{
				WFNotificationActionTitle: {
					WFSerializationType: 'WFTextTokenString',
					Value: {
						string: '\uFFFC',
						attachmentsByRange: { '{0, 1}': actionOutput('Notification title') },
					},
				},
				WFNotificationActionBody: {
					WFSerializationType: 'WFTextTokenString',
					Value: {
						string: '\uFFFC',
						attachmentsByRange: { '{0, 1}': actionOutput('Notification body') },
					},
				},
			},
			unreachable,
			signedOut,
			unreachable,
			unreachable,
		])
		expect(named('Notification title').WFDictionaryKey).toBe('title')
		expect(named('Notification body').WFDictionaryKey).toBe('body')
		expect(named('Error code').WFDictionaryKey).toBe('code')
		expect(named('Card URL').WFDictionaryKey).toBe('open')
		expect(actions.find(({ id }) => id === 'openurl')?.parameters).toMatchObject({
			WFInput: { Value: { attachmentsByRange: { '{0, 1}': actionOutput('Card URL') } } },
		})
	})

	it('contains no credentials, concrete hosts, email addresses or device names', () => {
		expect(xml).not.toMatch(/sp1_[A-Za-z0-9_-]+/u)
		expect(xml).not.toMatch(/https?:\/\/[\p{L}\d%]|https?:\/\/\[[\dA-Fa-f:]/iu)
		expect(xml).not.toMatch(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/u)
		expect(xml).not.toMatch(
			/\blocalhost\b|\b[\w-]+\.(?:local|lan|internal|ts\.net)\b|\b(?:macbook|imac|mac-mini|desktop|laptop)(?:[-_][\w-]+)?\b/iu,
		)
	})
})
