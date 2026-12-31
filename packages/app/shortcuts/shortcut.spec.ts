// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { describe, expect, it } from 'bun:test'
import { postOversizedShortcut, postShortcutWithoutCredentials } from '#tests/setup/shortcut'
import { object, parse, string } from 'valibot'

import { definition } from './definition'
import { render } from './render'
import { actionOutput, actions, ids, named, workflow, xml } from './shortcut-fixture'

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
		expect(named('Menu key')).toMatchObject({
			WFReplaceTextFind: '.',
			WFReplaceTextReplace: '·',
			WFReplaceTextRegularExpression: false,
		})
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
			{
				WFNotificationActionTitle: 'Not saved',
				WFNotificationActionBody:
					'Too long for one note. The text is on your clipboard; paste a shorter selection.',
			},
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

	it('recognizes the route’s sign-out and size errors and falls back for other replies', async () => {
		const responses = await Promise.all([postShortcutWithoutCredentials(), postOversizedShortcut()])

		const errorEnvelope = object({ error: object({ code: string() }) })

		const errors = await Promise.all(
			responses.map(async (response) => parse(errorEnvelope, await response.json()).error.code),
		)

		const index = actions.findIndex(
			({ parameters }) => parameters.CustomOutputName === 'Error details',
		)

		const branch = actions.slice(index - 1, index + 13)

		expect(responses.map(({ status }) => status)).toEqual([401, 413])
		expect(errors).toEqual(['unauthorized', 'body_too_large'])
		expect(branch.map(({ id }) => id)).toEqual([
			'conditional',
			'getvalueforkey',
			'getvalueforkey',
			'conditional',
			'notification',
			'exit',
			'conditional',
			'conditional',
			'notification',
			'exit',
			'conditional',
			'conditional',
			'notification',
			'exit',
		])

		const [
			hasError,
			details,
			code,
			unauthorized,
			signedOut,
			,
			endUnauthorized,
			tooLarge,
			tooLong,
			,
			endTooLarge,
			endError,
			unreachable,
		] = branch.map(({ parameters }) => parameters)

		expect(hasError).toMatchObject({
			WFControlFlowMode: 0,
			WFCondition: 99,
			WFConditionalActionString: 'error',
			WFInput: { Variable: { Value: actionOutput('Response keys') } },
		})
		expect(details).toMatchObject({
			WFDictionaryKey: 'error',
			WFGetDictionaryValueType: 'Value',
			WFInput: { Value: actionOutput('Response') },
		})
		expect(code).toMatchObject({
			WFDictionaryKey: 'code',
			WFGetDictionaryValueType: 'Value',
			WFInput: { Value: actionOutput('Error details') },
		})
		expect([unauthorized, tooLarge]).toMatchObject(
			errors.map((error) => ({
				WFControlFlowMode: 0,
				WFCondition: 4,
				WFConditionalActionString: error,
				WFInput: { Variable: { Value: actionOutput('Error code') } },
			})),
		)
		expect(endUnauthorized).toEqual({
			GroupingIdentifier: unauthorized.GroupingIdentifier,
			WFControlFlowMode: 2,
		})
		expect(endError).toEqual({
			GroupingIdentifier: hasError.GroupingIdentifier,
			WFControlFlowMode: 2,
		})
		expect(endTooLarge).toEqual({
			GroupingIdentifier: tooLarge.GroupingIdentifier,
			WFControlFlowMode: 2,
		})
		expect(signedOut).toEqual({
			WFNotificationActionTitle: 'This device is signed out',
			WFNotificationActionBody: 'Install the Shortcut again from Settings › Devices',
		})
		expect(tooLong).toEqual({
			WFNotificationActionTitle: 'Not saved',
			WFNotificationActionBody:
				'Too long for one note. The text is on your clipboard; paste a shorter selection.',
		})
		expect(unreachable).toEqual({
			WFNotificationActionTitle: 'Can’t reach your server',
			WFNotificationActionBody: 'The text is on your clipboard, so nothing is lost',
		})
	})

	it('reads every response value as text before comparing it', () => {
		const comparisons = actions.filter(
			({ parameters }) => 'WFConditionalActionString' in parameters,
		)

		const asText = [
			{ Type: 'WFCoercionVariableAggrandizement', CoercionItemClass: 'WFStringContentItem' },
		]

		expect(comparisons.map(({ parameters }) => parameters.WFInput)).toMatchObject(
			Array.from({ length: 6 }, () => ({ Variable: { Value: { Aggrandizements: asText } } })),
		)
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
