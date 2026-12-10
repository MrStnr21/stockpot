// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import {
	action,
	attachment,
	condition,
	control,
	dictionaryField,
	fields,
	notify,
	output,
	text,
	type PlistDictionary,
} from './render'

function literal(value: string | PlistDictionary, name?: string) {
	return action('gettext', { WFTextActionText: value }, name)
}

function listItem(list: string, name: string, specifier: 'First Item' | 'Last Item') {
	return action(
		'getitemfromlist',
		{ WFInput: attachment(output(list)), WFItemSpecifier: specifier },
		name,
	)
}

function dictionaryValue(dictionary: string, key: string | PlistDictionary, name: string) {
	return action(
		'getvalueforkey',
		{
			WFInput: attachment(output(dictionary)),
			WFGetDictionaryValueType: 'Value',
			WFDictionaryKey: key,
		},
		name,
	)
}

const signedOut = notify(
	'This device is signed out',
	'Install the Shortcut again from Settings › Devices',
)

const unreachable = notify(
	'Can’t reach your server',
	'The text is on your clipboard, so nothing is lost',
)

const stop = action('exit')

const shortcutInput = { Type: 'ExtensionInput' }

const step = { Type: 'Variable', VariableName: 'Step' }

const setupActions = [
	literal('', 'Setup code'),
	action(
		'text.match',
		{
			text: text`${output('Setup code')}`,
			WFMatchTextPattern: String.raw`^https://[^#\s]+#sp1_[A-Za-z0-9_-]+$`,
			WFMatchTextCaseSensitive: true,
		},
		'Matched setup code',
	),
	condition('Invalid setup', output('Matched setup code'), 101),
	signedOut,
	stop,
	control('conditional', 'Invalid setup', 2),
	action(
		'text.split',
		{
			text: text`${output('Matched setup code')}`,
			WFTextSeparator: 'Custom',
			WFTextCustomSeparator: '#',
		},
		'Setup parts',
	),
	listItem('Setup parts', 'Server origin', 'First Item'),
	listItem('Setup parts', 'Device token', 'Last Item'),
	// The setup-code shape alone also matches paths, queries and userinfo.
	action(
		'text.match',
		{
			text: text`${output('Server origin')}`,
			WFMatchTextPattern: String.raw`^https://(?:[A-Za-z0-9._-]+|\[[0-9A-Fa-f:.]+\])(?::[0-9]{1,5})?\z`,
			WFMatchTextCaseSensitive: true,
		},
		'Matched origin',
	),
	condition('Invalid origin', output('Matched origin'), 101),
	signedOut,
	stop,
	control('conditional', 'Invalid origin', 2),
]

const captureActions = [
	action('detect.text', { WFInput: attachment(shortcutInput) }, 'Shared text'),
	action('detect.link', { WFInput: text`${shortcutInput}` }, 'Shared URLs'),
	condition('Has URL', output('Shared URLs'), 100),
	listItem('Shared URLs', 'First shared URL', 'First Item'),
	control('conditional', 'Has URL', 1),
	literal('null'),
	control('conditional', 'Has URL', { mode: 2, name: 'URL or null' }),
	condition('Has text', output('Shared text'), 100),
	literal(text`${output('Shared text')}`),
	control('conditional', 'Has text', 1),
	condition('URL only', output('Shared URLs'), 100),
	literal(text`${output('URL or null')}`),
	control('conditional', 'URL only', 1),
	action('ask', { WFInputType: 'Text', WFAskActionPrompt: 'What’s the word, term or idea?' }),
	control('conditional', 'URL only', 2),
	control('conditional', 'Has text', { mode: 2, name: 'Captured text' }),
	condition('Clipboard URL', output('Shared URLs'), 100),
	action('gettext', {
		WFTextActionText: text`${output('Captured text')}
${output('URL or null')}`,
	}),
	control('conditional', 'Clipboard URL', 1),
	literal(text`${output('Captured text')}`),
	control('conditional', 'Clipboard URL', { mode: 2, name: 'Clipboard text' }),
	action('setclipboard', { WFInput: attachment(output('Clipboard text')), WFLocalOnly: true }),
]

const captureFields = fields({
	v: dictionaryField(text`1`, 3),
	input: dictionaryField(text`${output('Captured text')}`),
	url: dictionaryField(text`${output('URL or null')}`),
	step: dictionaryField(text`${step}`),
})

const requestHeaders = fields({
	Authorization: dictionaryField(text`Bearer ${output('Device token')}`),
	'Content-Type': dictionaryField(text`application/json`),
})

const requestActions = [
	/* The Dictionary action escapes arbitrary capture text. The request uses a JSON file
	 * body to carry actual null values, which the dictionary editor cannot express. */
	action('dictionary', { WFItems: captureFields }, 'Capture dictionary'),
	action('detect.text', { WFInput: attachment(output('Capture dictionary')) }, 'Capture JSON text'),
	action(
		'text.replace',
		{
			WFInput: text`${output('Capture JSON text')}`,
			WFReplaceTextFind: String.raw`("(?:url|step)"\s*:\s*)"null"`,
			WFReplaceTextReplace: '$1null',
			WFReplaceTextRegularExpression: true,
		},
		'Capture JSON',
	),
	action(
		'base64encode',
		{
			WFInput: attachment(output('Capture JSON')),
			WFBase64LineBreakMode: 'None',
			WFEncodeMode: 'Encode',
		},
		'Encoded JSON',
	),
	// Decode to file data so the HTTP action receives a file output.
	action(
		'base64encode',
		{ WFInput: attachment(output('Encoded JSON')), WFEncodeMode: 'Decode' },
		'JSON data',
	),
	action(
		'setitemname',
		{
			WFInput: attachment(output('JSON data')),
			WFName: 'capture.json',
		},
		'Capture file',
	),
	action(
		'downloadurl',
		{
			WFURL: text`${output('Server origin')}/api/shortcut`,
			WFHTTPMethod: 'POST',
			WFHTTPBodyType: 'File',
			WFRequestVariable: attachment(output('Capture file')),
			WFHTTPHeaders: requestHeaders,
		},
		'Server response',
	),
	action('detect.dictionary', { WFInput: attachment(output('Server response')) }, 'Response'),
]

const responseActions = [
	action(
		'getvalueforkey',
		{
			WFInput: attachment(output('Response')),
			WFGetDictionaryValueType: 'All Keys',
		},
		'Response keys',
	),
	condition('Has kind', output('Response keys'), { code: 99, operand: 'kind' }),
	dictionaryValue('Response', 'kind', 'Response kind'),
	condition('Menu response', output('Response kind'), { code: 4, operand: 'menu' }),
	dictionaryValue('Response', 'items', 'Menu items'),
	dictionaryValue('Response', 'prompt', 'Menu prompt'),
	action(
		'choosefromlist',
		{
			WFInput: attachment(output('Menu items')),
			WFChooseFromListActionPrompt: text`${output('Menu prompt')}`,
			WFChooseFromListActionSelectMultiple: false,
		},
		'Chosen item',
	),
	condition('Cancelled menu', output('Chosen item'), 101),
	stop,
	control('conditional', 'Cancelled menu', 2),
	dictionaryValue('Response', 'steps', 'Menu steps'),
	action(
		'text.replace',
		{
			WFInput: text`${output('Chosen item')}`,
			WFReplaceTextFind: '.',
			WFReplaceTextReplace: '·',
			WFReplaceTextRegularExpression: false,
		},
		'Menu key',
	),
	dictionaryValue('Menu steps', text`${output('Menu key')}`, 'Next step'),
	action('setvariable', { WFVariableName: 'Step', WFInput: attachment(output('Next step')) }),
	control('conditional', 'Menu response', 1),
	condition('Done response', output('Response kind'), { code: 4, operand: 'done' }),
	dictionaryValue('Response', 'title', 'Notification title'),
	dictionaryValue('Response', 'body', 'Notification body'),
	notify(text`${output('Notification title')}`, text`${output('Notification body')}`),
	dictionaryValue('Response', 'open', 'Card URL'),
	condition('Has card URL', output('Card URL'), 100),
	action('openurl', { WFInput: text`${output('Card URL')}` }),
	control('conditional', 'Has card URL', 2),
	stop,
	control('conditional', 'Done response', 2),
	unreachable,
	stop,
	control('conditional', 'Menu response', 2),
	control('conditional', 'Has kind', 1),
	condition('Has error', output('Response keys'), { code: 99, operand: 'error' }),
	dictionaryValue('Response', 'error', 'Error details'),
	dictionaryValue('Error details', 'code', 'Error code'),
	condition('Unauthorized response', output('Error code'), { code: 4, operand: 'unauthorized' }),
	signedOut,
	stop,
	control('conditional', 'Unauthorized response', 2),
	condition('Body too large', output('Error code'), { code: 4, operand: 'body_too_large' }),
	notify(
		'Not saved',
		'Too long for one note. The text is on your clipboard; paste a shorter selection.',
	),
	stop,
	control('conditional', 'Body too large', 2),
	control('conditional', 'Has error', 2),
	unreachable,
	stop,
	control('conditional', 'Has kind', 2),
]

export const definition = {
	WFWorkflowName: 'Add to stockpot',
	WFWorkflowIcon: { WFWorkflowIconStartColor: 431_817_727, WFWorkflowIconGlyphNumber: 59_772 },
	WFWorkflowTypes: ['ActionExtension'],
	WFWorkflowHasShortcutInputVariables: true,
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
	WFWorkflowActions: [
		...setupActions,
		...captureActions,
		literal('null', 'First step'),
		action('setvariable', { WFVariableName: 'Step', WFInput: attachment(output('First step')) }),
		control('repeat.count', 'Server menus', { mode: 0, parameters: { WFRepeatCount: 5 } }),
		...requestActions,
		...responseActions,
		control('repeat.count', 'Server menus', 2),
		unreachable,
	],
} as const
