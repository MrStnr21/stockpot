// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { CryptoHasher } from 'bun'

export interface PlistDictionary {
	readonly [key: string]: PlistValue
}

export type PlistValue = string | number | boolean | readonly PlistValue[] | PlistDictionary

export function isPlistArray(value: PlistValue | undefined): value is readonly PlistValue[] {
	return Array.isArray(value)
}

function escapeXml(value: string): string {
	return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
}

function element(value: PlistValue, depth: number): string {
	const indent = '\t'.repeat(depth)

	// oxlint-disable-next-line anti-slop/no-runtime-typeof -- Choose the XML tag for the typed plist scalar.
	if (typeof value === 'string') {
		return `${indent}<string>${escapeXml(value)}</string>`
	}

	// oxlint-disable-next-line anti-slop/no-runtime-typeof -- Plist numbers have integer and real XML tags.
	if (typeof value === 'number') {
		const tag = Number.isInteger(value) ? 'integer' : 'real'

		return `${indent}<${tag}>${value}</${tag}>`
	}

	// oxlint-disable-next-line anti-slop/no-runtime-typeof -- Plist booleans use standalone true and false XML tags.
	if (typeof value === 'boolean') {
		return `${indent}<${value}/>`
	}

	if (isPlistArray(value)) {
		const children = value.map((child) => element(child, depth + 1))

		return [`${indent}<array>`, ...children, `${indent}</array>`].join('\n')
	}

	const pairs = Object.entries(value)
		.toSorted(([left], [right]) => (left < right ? -1 : Number(left > right)))
		.flatMap(([key, child]) => [
			`${indent}\t<key>${escapeXml(key)}</key>`,
			element(child, depth + 1),
		])

	return [`${indent}<dict>`, ...pairs, `${indent}</dict>`].join('\n')
}

export function render(root: PlistDictionary): string {
	return [
		'<?xml version="1.0" encoding="UTF-8"?>',
		'<!-- SPDX-License-Identifier: AGPL-3.0-or-later',
		'     SPDX-FileCopyrightText: 2026 The stockpot authors -->',
		'<plist version="1.0">',
		element(root, 1),
		'</plist>',
		'',
	].join('\n')
}

function uuid(name: string): string {
	const hash = new CryptoHasher('sha256').update(`stockpot/shortcut/${name}`).digest('hex')

	return [
		hash.slice(0, 8),
		hash.slice(8, 12),
		`8${hash.slice(13, 16)}`,
		`8${hash.slice(17, 20)}`,
		hash.slice(20, 32),
	]
		.join('-')
		.toUpperCase()
}

export function output(name: string): PlistDictionary {
	return { Type: 'ActionOutput', OutputName: name, OutputUUID: uuid(name) }
}

export function attachment(reference: PlistDictionary): PlistDictionary {
	return { WFSerializationType: 'WFTextTokenAttachment', Value: reference }
}

export function text(
	literals: TemplateStringsArray,
	...references: readonly PlistDictionary[]
): PlistDictionary {
	let [string] = literals
	const attachmentsByRange: Record<string, PlistDictionary> = {}

	for (const [index, reference] of references.entries()) {
		attachmentsByRange[`{${string.length}, 1}`] = reference
		string += `\uFFFC${literals[index + 1]}`
	}

	return { WFSerializationType: 'WFTextTokenString', Value: { string, attachmentsByRange } }
}

export function action(
	identifier: string,
	parameters: PlistDictionary = {},
	name?: string,
): PlistDictionary {
	const outputParameters = { ...parameters }

	if (name !== undefined) {
		outputParameters.UUID = uuid(name)
		outputParameters.CustomOutputName = name
	}

	return {
		WFWorkflowActionIdentifier: `is.workflow.actions.${identifier}`,
		WFWorkflowActionParameters: outputParameters,
	}
}

export function notify(
	title: string | PlistDictionary,
	body: string | PlistDictionary,
): PlistDictionary {
	return action('notification', {
		WFNotificationActionTitle: title,
		WFNotificationActionBody: body,
	})
}

interface ControlParameters {
	readonly mode: 0 | 1 | 2
	readonly parameters?: PlistDictionary
	readonly name?: string
}

export function control(
	identifier: 'conditional' | 'repeat.count',
	group: string,
	options: 1 | 2 | ControlParameters,
): PlistDictionary {
	const { mode, parameters, name } = options === 1 || options === 2 ? { mode: options } : options

	return action(
		identifier,
		{ ...parameters, GroupingIdentifier: uuid(group), WFControlFlowMode: mode },
		name,
	)
}

/* Shortcuts refuses to compare text with an output of unknown type, such as a dictionary value,
 * so a text test reads it as text. */
const asText = [
	{ Type: 'WFCoercionVariableAggrandizement', CoercionItemClass: 'WFStringContentItem' },
]

export function condition(
	group: string,
	reference: PlistDictionary,
	test: 100 | 101 | { readonly code: 4 | 99; readonly operand: string },
): PlistDictionary {
	if (test === 100 || test === 101) {
		const input = { Type: 'Variable', Variable: attachment(reference) }

		return control('conditional', group, {
			mode: 0,
			parameters: { WFInput: input, WFCondition: test },
		})
	}

	const input = {
		Type: 'Variable',
		Variable: attachment({ ...reference, Aggrandizements: asText }),
	}

	return control('conditional', group, {
		mode: 0,
		parameters: { WFInput: input, WFCondition: test.code, WFConditionalActionString: test.operand },
	})
}

interface DictionaryField {
	readonly WFItemType: 0 | 3
	readonly WFValue: PlistDictionary
}

export function dictionaryField(value: PlistDictionary, itemType: 0 | 3 = 0): DictionaryField {
	return { WFItemType: itemType, WFValue: value }
}

export function fields(items: Readonly<Record<string, DictionaryField>>): PlistDictionary {
	return {
		WFSerializationType: 'WFDictionaryFieldValue',
		Value: {
			WFDictionaryFieldValueItems: Object.entries(items).map(([key, { WFItemType, WFValue }]) => ({
				WFKey: {
					WFSerializationType: 'WFTextTokenString',
					Value: { string: key, attachmentsByRange: {} },
				},
				WFItemType,
				WFValue,
			})),
		},
	}
}
