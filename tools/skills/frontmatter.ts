// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { YAML } from 'bun'
import * as v from 'valibot'

const skillName = /^[a-z0-9]+(?:-[a-z0-9]+)*$/u

const fields = new Set([
	'name',
	'description',
	'license',
	'compatibility',
	'metadata',
	'allowed-tools',
])

// The reference validator parses strictyaml, which refuses much of what Bun's parser accepts. So the
// check allows only plain forms instead of listing the refused ones: a bare key with a one-line or
// block value, and `metadata:` followed by entries indented by two spaces.
const scalar = String.raw`(?:"[^"\\]*"|'[^']*'|[^\s"'{}[\],&*!|>%@\x60#][^#\x00-\x1f\x7f]*)`

const entry = new RegExp(`^(?<key>[a-z]+(?:-[a-z]+)*): +(?<value>[>|]-?|${scalar})$`, 'u')

const metadataEntry = new RegExp(`^  (?<key>[A-Za-z0-9_-]+): +${scalar}$`, 'u')

const mapping = v.record(v.string(), v.unknown())

const nameField = v.pipe(v.string(), v.maxLength(64), v.regex(skillName))

const stringMap = v.record(v.string(), v.string())

function nonBlankString(maxLength: number) {
	return v.pipe(
		v.string(),
		v.regex(new RegExp(`^.{1,${maxLength}}$`, 'su')),
		v.check((value) => value.trim() !== ''),
	)
}

const descriptionField = nonBlankString(1024)

const compatibilityField = nonBlankString(500)

type Block = 'text' | 'metadata' | null

/** Forms that Bun.YAML reads but the reference validator refuses or splits in the wrong place. */
function strictnessProblems(lines: string[]) {
	const keys: string[] = []
	let block: Block = null
	let isPlain = true

	for (const line of lines.filter((candidate) => !/^ *$/u.test(candidate))) {
		if (line.startsWith(' ')) {
			const key = block === 'metadata' ? metadataEntry.exec(line)?.groups?.key : undefined

			if (key !== undefined) {
				keys.push(`metadata.${key}`)
			} else if (block !== 'text') {
				isPlain = false
			}

			continue
		}

		const groups = line === 'metadata:' ? { key: 'metadata' } : entry.exec(line)?.groups

		if (groups === undefined) {
			isPlain = false
			block = null

			continue
		}

		keys.push(groups.key ?? '')
		block = line === 'metadata:' ? 'metadata' : null

		if (/^[>|]-?$/u.test(groups.value ?? '')) {
			block = 'text'
		}
	}

	const problems: string[] = []

	if (new Set(keys).size !== keys.length) {
		problems.push('frontmatter repeats a key')
	}

	if (!isPlain) {
		problems.push(
			'frontmatter allows only plain keys, one-line or block values and metadata entries',
		)
	}

	if (lines.some((line) => line.includes('---'))) {
		problems.push('frontmatter must not contain ---')
	}

	return problems
}

function parsedProblems(yaml: string, directory: string) {
	let parsed: unknown

	try {
		parsed = YAML.parse(yaml)
	} catch {
		return ['invalid YAML frontmatter']
	}

	if (Array.isArray(parsed) || !v.is(mapping, parsed)) {
		return ['frontmatter must be a mapping']
	}

	const problems = Object.keys(parsed)
		.filter((key) => !fields.has(key))
		.map((key) => `unknown frontmatter field: ${key}`)

	const { name, description, license, compatibility, metadata } = parsed

	if (Object.hasOwn(parsed, 'allowed-tools')) {
		problems.push('allowed-tools is forbidden')
	}

	if (!v.is(nameField, name)) {
		problems.push('name must be 1–64 lowercase letters, digits or single hyphen-separated words')
	} else if (name !== directory) {
		problems.push('name must match its directory')
	}

	if (!v.is(descriptionField, description)) {
		problems.push('description must be a non-blank string of at most 1024 characters')
	}

	if (Object.hasOwn(parsed, 'license') && !v.is(v.string(), license)) {
		problems.push('license must be a string')
	}

	if (Object.hasOwn(parsed, 'compatibility') && !v.is(compatibilityField, compatibility)) {
		problems.push('compatibility must be a non-blank string of at most 500 characters')
	}

	if (
		Object.hasOwn(parsed, 'metadata') &&
		(Array.isArray(metadata) || !v.is(stringMap, metadata))
	) {
		problems.push('metadata must map strings to strings')
	}

	return problems
}

/** The problems of the lines between a skill's two --- delimiters, for the skill in `directory`. */
export function frontmatterProblems(lines: string[], directory: string): string[] {
	const nonPrintable = /(?![\t\n])[\p{Cc}\u2028\u2029\uFFFE\uFFFF]/u

	if (lines.some((line) => nonPrintable.test(line))) {
		return ['frontmatter contains a non-printable character']
	}

	const problems = parsedProblems(lines.join('\n'), directory)

	// A wrong field already fails the skill; the form is judged once the fields are right.
	return problems.length > 0 ? problems : strictnessProblems(lines)
}
