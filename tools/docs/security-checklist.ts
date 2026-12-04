// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import {
	createSourceFile,
	forEachChild,
	isCallExpression,
	isIdentifier,
	isPropertyAccessExpression,
	isStringLiteralLike,
	ScriptTarget,
	type Node,
} from 'typescript'

const checklistHeading = /^## Checklist\s*$/u

const nextSection = /^#{1,2}\s/u

const listItem = /^\s*(?:[-+*]|\d+[.)])\s/u

const checkedItem =
	/^- \[x\] \*\*(?<id>(?:HDR|RATE|AUTH|KEY|NET|DEP|REP|DATA)[1-9]\d*)\*\* \S.*? (?<kind>Test|Note): (?<evidence>\S.*?)\s*$/u

const testReference = /^`(?<path>[\w./[\]-]+)` › "(?<name>[^"]+)"$/u

type ReadSource = (path: string) => Promise<string | undefined>

function testNames(path: string, source: string): Set<string> {
	const names = new Set<string>()

	function visit(node: Node) {
		if (isCallExpression(node)) {
			const { expression } = node

			const callee =
				isCallExpression(expression) &&
				isPropertyAccessExpression(expression.expression) &&
				expression.expression.name.text === 'each'
					? expression.expression.expression
					: expression

			const [name] = node.arguments

			if (
				isIdentifier(callee) &&
				(callee.text === 'it' || callee.text === 'test') &&
				name !== undefined &&
				isStringLiteralLike(name)
			) {
				names.add(name.text)
			}
		}

		forEachChild(node, visit)
	}

	visit(createSourceFile(path, source, ScriptTarget.Latest))

	return names
}

async function checkReference(reference: string, location: string, readSource: ReadSource) {
	const { path, name } = testReference.exec(reference)?.groups ?? {}

	if (
		path === undefined ||
		name === undefined ||
		path.split('/').some((part) => part === '' || part === '.' || part === '..')
	) {
		return [`${location}: invalid test reference ${reference}`]
	}

	const source = await readSource(path)

	if (source === undefined) {
		return [`${location}: missing test file ${path}`]
	}

	return testNames(path, source).has(name)
		? []
		: [`${location}: test "${name}" not found in ${path}`]
}

export async function checkSecurityChecklist(
	markdown: string,
	readSource: ReadSource,
): Promise<string[]> {
	const lines = markdown.split('\n')
	const heading = lines.findIndex((line) => checklistHeading.test(line))

	if (heading === -1) {
		return ['Missing ## Checklist']
	}

	const afterHeading = lines.slice(heading + 1)
	const end = afterHeading.findIndex((line) => nextSection.test(line))

	const items = afterHeading
		.slice(0, end === -1 ? afterHeading.length : end)
		.map((line, index) => ({ line, number: heading + index + 2 }))
		.filter(({ line }) => listItem.test(line))

	if (items.length === 0) {
		return ['No list items under ## Checklist']
	}

	const seen = new Set<string>()

	const issues = await Promise.all(
		items.map(async ({ line, number }): Promise<string[]> => {
			const { id, kind, evidence } = checkedItem.exec(line)?.groups ?? {}
			const location = `Line ${number}`

			if (id === undefined || evidence === undefined) {
				return [`${location}: expected a checked item with an ID and Test or Note evidence`]
			}

			if (seen.has(id)) {
				return [`${location}: duplicate ID ${id}`]
			}

			seen.add(id)

			if (kind === 'Note') {
				return []
			}

			const referenceIssues = await Promise.all(
				evidence
					.split(/; (?=`)/u)
					.map(async (reference) => checkReference(reference, location, readSource)),
			)

			return referenceIssues.flat()
		}),
	)

	return issues.flat()
}
