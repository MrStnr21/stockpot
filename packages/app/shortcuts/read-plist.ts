// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { isPlistArray, type PlistDictionary, type PlistValue } from './render'

function requireTag(tokens: Iterator<RegExpMatchArray, undefined>, expected: string): void {
	const next = tokens.next().value?.[0]

	if (next !== expected) {
		throw new Error(`Expected ${expected} in the Shortcut plist`)
	}
}

function unescapeXml(value: string): string {
	return value.replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&amp;', '&')
}

function readElement(
	tag: RegExpMatchArray,
	tokens: Iterator<RegExpMatchArray, undefined>,
): PlistValue {
	switch (tag[1]) {
		case 'string': {
			return unescapeXml(tag[2])
		}

		case 'integer':
		case 'real': {
			return Number(tag[2])
		}

		default: {
			break
		}
	}

	switch (tag[0]) {
		case '<true/>': {
			return true
		}

		case '<false/>': {
			return false
		}

		case '<array>': {
			const values: PlistValue[] = []
			let child = tokens.next().value

			while (child !== undefined && child[0] !== '</array>') {
				values.push(readElement(child, tokens))
				child = tokens.next().value
			}

			if (child === undefined) {
				throw new Error('Unclosed plist array')
			}

			return values
		}

		case '<dict>': {
			const entries: [string, PlistValue][] = []
			let key = tokens.next().value

			while (key !== undefined && key[0] !== '</dict>') {
				const child = tokens.next().value

				if (key[1] !== 'key' || child === undefined) {
					throw new Error('Expected a plist key and value')
				}

				entries.push([unescapeXml(key[2]), readElement(child, tokens)])
				key = tokens.next().value
			}

			if (key === undefined) {
				throw new Error('Unclosed plist dictionary')
			}

			return Object.fromEntries(entries)
		}

		default: {
			throw new Error(`Unexpected plist element ${tag[0]}`)
		}
	}
}

export function readPlist(xml: string): PlistDictionary {
	const tokens = xml.matchAll(
		/<(?<tag>key|string|integer|real)>(?<content>[^<]*)<\/\k<tag>>|<[^>]+>|[^<\s]+/gu,
	)

	requireTag(tokens, '<?xml version="1.0" encoding="UTF-8"?>')
	requireTag(
		tokens,
		'<!-- SPDX-License-Identifier: AGPL-3.0-or-later\n     SPDX-FileCopyrightText: 2026 The stockpot authors -->',
	)
	requireTag(tokens, '<plist version="1.0">')
	const root = tokens.next().value

	if (root === undefined) {
		throw new Error('Missing plist root')
	}

	const value = dict(readElement(root, tokens))
	requireTag(tokens, '</plist>')

	if (tokens.next().done !== true) {
		throw new Error('Unexpected data after the plist root')
	}

	return value
}

export function dict(value: PlistValue | undefined): PlistDictionary {
	if (!(value instanceof Object) || isPlistArray(value)) {
		throw new TypeError('Expected a plist dictionary')
	}

	return value
}

export function array(value: PlistValue | undefined): readonly PlistValue[] {
	if (!isPlistArray(value)) {
		throw new TypeError('Expected a plist array')
	}

	return value
}
