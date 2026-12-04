// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { file } from 'bun'
import { describe, expect, it } from 'bun:test'
import { resolve } from 'node:path'

import { checkSecurityChecklist } from './security-checklist.ts'

const sources = new Map([
	['src/example.spec.ts', "// it('removed test', () => {})\nit('keeps the session', () => {})"],
	['src/[id].spec.ts', "test.each([301])('refuses %d', () => {})"],
])

async function readFixture(path: string) {
	return sources.get(path)
}

describe('checkSecurityChecklist', () => {
	it('accepts test and note evidence in the checklist section', async () => {
		const markdown = `# Security

- A deployment instruction

## Checklist

### Headers

- [x] **HDR1** Keeps the policy. Test: \`src/example.spec.ts\` › "keeps the session"; \`src/[id].spec.ts\` › "refuses %d"
- [x] **HDR2** Applies only to dynamic responses. Note: The static host serves assets.

### Data

- [x] **DATA1** Keeps the session. Test: \`src/example.spec.ts\` › "keeps the session"

## Other information

- Outside the checklist`

		expect(await checkSecurityChecklist(markdown, readFixture)).toEqual([])
	})

	it.each([
		['- [ ] **HDR1** A claim. Note: Evidence', 'expected a checked item'],
		['- [x] **HDR1** A claim.', 'expected a checked item'],
		['- [x] **HDR1** A claim. Note: ', 'expected a checked item'],
		['- [x] **HDR1** A claim. Test: src/example.spec.ts', 'invalid test reference'],
		['1. A claim.', 'expected a checked item'],
		['- [x] **HDR1** A claim. Test: `src/missing.spec.ts` › "a case"', 'missing test file'],
		[
			'- [x] **HDR1** A claim. Test: `src/example.spec.ts` › "keeps the"',
			'test "keeps the" not found',
		],
		[
			'- [x] **HDR1** A claim. Test: `src/example.spec.ts` › "removed test"',
			'test "removed test" not found',
		],
	])('rejects the malformed or unsupported item %s', async (item, reason) => {
		const issues = await checkSecurityChecklist(`## Checklist\n\n${item}`, readFixture)

		expect(issues).toHaveLength(1)
		expect(issues[0]).toStartWith(`Line 3: ${reason}`)
	})

	it('rejects duplicate IDs across subsections', async () => {
		const markdown = `## Checklist

### Headers
- [x] **HDR1** First claim. Note: Evidence.

### Other headers
- [x] **HDR1** Second claim. Note: Evidence.`

		expect(await checkSecurityChecklist(markdown, readFixture)).toEqual([
			'Line 7: duplicate ID HDR1',
		])
	})

	it.each([
		['# Security', 'Missing ## Checklist'],
		['## Checklist\n### Headers', 'No list items under ## Checklist'],
	])('rejects a missing or empty checklist in %j', async (markdown, reason) => {
		expect(await checkSecurityChecklist(markdown, readFixture)).toEqual([reason])
	})

	it('finds valid evidence for every item in docs/security.md', async () => {
		const root = resolve(import.meta.dir, '../..')
		const markdown = await file(resolve(root, 'docs/security.md')).text()

		const issues = await checkSecurityChecklist(markdown, async (path) => {
			const source = file(resolve(root, path))

			return (await source.exists()) ? source.text() : undefined
		})

		expect(issues).toEqual([])
	})
})
