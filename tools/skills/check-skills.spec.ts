// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { describe, expect, it } from 'bun:test'

import { decodeSkill, findSkillProblems } from './check-skills.ts'

const path = 'skills/stockpot-demo/SKILL.md'

const guide = 'docs/guide.md'

const frontmatter = 'name: stockpot-demo\ndescription: A guide for demo operations.'

const safety =
	'<!-- stockpot-safety:start -->\nKeep the keys private.\n<!-- stockpot-safety:end -->'

const guideUrl = 'https://github.com/MrStnr21/stockpot/blob/main/docs/guide.md'

const body = ['# Demo', '', safety, '', `[Start](${guideUrl}#first-run)`].join('\n')

function skill(yaml = frontmatter, instructions = body) {
	return ['---', yaml, '---', instructions].join('\n')
}

function check(markdown: string, source = path) {
	return findSkillProblems(
		new Map([
			[source, markdown],
			[guide, '## First run'],
		]),
		new Set([source, guide]),
	)
}

describe('findSkillProblems', () => {
	it('accepts a valid skill, tracked guide links and allowed external targets', () => {
		expect(
			check(
				skill(
					`${frontmatter}\nlicense: AGPL-3.0-or-later\ncompatibility: "Bun"\nmetadata:\n  version: "1"`,
					`${body}\n[Top](#demo) [Web](http://example.net) [Email](mailto:owner@example.net)`,
				),
			),
		).toEqual([])
	})

	it('reports an empty skills directory even if an untracked skill exists', () => {
		const untracked = new Map([[path, skill()]])

		expect(findSkillProblems(untracked, new Set())).toEqual([
			{ source: 'skills/', line: 1, reason: 'no skills found' },
		])
	})

	it.each([
		'skills/README.md',
		'skills/stockpot-demo/skill.md',
		'skills/stockpot-demo/docs/SKILL.md',
	])('rejects the tracked path %s', (source) => {
		expect(check(skill(), source)).toContainEqual({
			source,
			line: 1,
			reason: 'expected skills/<dir>/SKILL.md',
		})
	})

	it.each([
		['a missing opening delimiter', skill().slice(4)],
		['a missing closing delimiter', skill().replace('\n---\n', '\n')],
	])('rejects %s', (_, markdown) => {
		expect(check(markdown)).toEqual([
			{ source: path, line: 1, reason: 'frontmatter must open and close with a --- line' },
		])
	})

	it.each([
		['invalid YAML', 'name: one: two', 'invalid YAML frontmatter'],
		['a sequence', '- name', 'frontmatter must be a mapping'],
		['an unknown key', `${frontmatter}\nother: some text`, 'unknown frontmatter field: other'],
		['allowed-tools', `${frontmatter}\nallowed-tools: ""`, 'allowed-tools is forbidden'],
		[
			'a mismatched name',
			frontmatter.replace('stockpot-demo', 'demo'),
			'name must match its directory',
		],
		['a number for license', `${frontmatter}\nlicense: 1`, 'license must be a string'],
		[
			'a sequence for metadata',
			`${frontmatter}\nmetadata:\n  - "1"`,
			'metadata must map strings to strings',
		],
		[
			'a number in metadata',
			`${frontmatter}\nmetadata:\n  version: 1`,
			'metadata must map strings to strings',
		],
	])('rejects %s in the frontmatter', (_, yaml, reason) => {
		expect(check(skill(yaml))).toEqual([{ source: path, line: 1, reason }])
	})

	it.each([
		'',
		'name: ""',
		'name: 5',
		'name: Stockpot',
		'name: -demo',
		'name: demo-',
		'name: one--two',
		`name: ${'a'.repeat(65)}`,
	])('rejects an invalid name field (%s)', (name) => {
		expect(check(skill(`${name}\ndescription: A guide.`))).toEqual([
			{
				source: path,
				line: 1,
				reason: 'name must be 1–64 lowercase letters, digits or single hyphen-separated words',
			},
		])
	})

	it.each(['', 'description: " "', 'description: 5', `description: ${'a'.repeat(1025)}`])(
		'rejects an invalid description field (%s)',
		(description) => {
			expect(check(skill(`name: stockpot-demo\n${description}`))).toEqual([
				{
					source: path,
					line: 1,
					reason: 'description must be a non-blank string of at most 1024 characters',
				},
			])
		},
	)

	it.each(['" "', '5', 'a'.repeat(501)])('rejects an invalid compatibility value (%s)', (value) => {
		expect(check(skill(`${frontmatter}\ncompatibility: ${value}`))).toEqual([
			{
				source: path,
				line: 1,
				reason: 'compatibility must be a non-blank string of at most 500 characters',
			},
		])
	})

	it.each([
		['an empty body', '', 'body is empty'],
		['over 500 lines', body + '\nx'.repeat(501), 'body exceeds 500 lines or 20000 characters'],
		[
			'over 20000 characters',
			`${body}\n${'x'.repeat(20_001)}`,
			'body exceeds 500 lines or 20000 characters',
		],
		[
			'no end marker',
			body.replace('<!-- stockpot-safety:end -->', ''),
			'expected one complete safety block',
		],
	])('rejects %s', (_, instructions, reason) => {
		expect(check(skill(frontmatter, instructions))).toContainEqual({
			source: path,
			line: 5,
			reason,
		})
	})

	it.each([
		['[Guide](../../docs/guide.md)', 'relative or unsupported link: ../../docs/guide.md'],
		['[Guide][]\n[Guide]: /docs/guide.md', 'relative or unsupported link: /docs/guide.md'],
		['[Guide]()', 'relative or unsupported link: '],
		[`[File](${guideUrl.replace('guide.md', 'lost.md')})`, '(not a tracked file)'],
		[`[Folder](${guideUrl.replace('/guide.md', '')})`, '(not a tracked file)'],
		[`[Heading](${guideUrl}#missing)`, 'no heading or anchor #missing in docs/guide.md'],
		[`[Tag](${guideUrl.replace('/main/', '/v1/')})`, 'use a GitHub blob/main link'],
		[
			'<https://raw.githubusercontent.com/MrStnr21/stockpot/main/docs/guide.md>',
			'use a GitHub blob/main link',
		],
	])('rejects the link %s', (link, reason) => {
		const [problem] = check(skill(frontmatter, `${body}\n${link}`))

		expect(problem).toMatchObject({ source: path, line: link.includes('\n') ? 13 : 12 })
		expect(problem?.reason).toContain(reason)
	})

	it.each([
		['a repeated key', 'license: A\nlicense: B', 'repeats a key'],
		['a repeated metadata key', 'metadata:\n  a: "1"\n  a: "2"', 'repeats a key'],
		['a quoted key', '"name": stockpot-demo', 'allows only plain keys'],
		['a spaced key', 'license : A', 'allows only plain keys'],
		['a flow mapping', 'metadata: {a: b}', 'allows only plain keys'],
		['a flow mapping below its key', 'metadata:\n  {a: b}', 'allows only plain keys'],
		['a quoted key with a flow mapping', '"metadata": {a: b}', 'allows only plain keys'],
		['an anchor', 'license: &id AGPL', 'allows only plain keys'],
		['an anchor below its key', 'license:\n  &id AGPL', 'allows only plain keys'],
		['a tag', 'license: !!str AGPL', 'allows only plain keys'],
		['a tag below its key', 'license:\n  !!str AGPL', 'allows only plain keys'],
		['a leading comma', 'license: ,x', 'allows only plain keys'],
		['a control character', 'license: a\u0007', 'non-printable character'],
		['a control in a quoted value', 'license: "a\u007F"', 'non-printable character'],
		['a control in block text', 'license: |-\n  a\u009F', 'non-printable character'],
		['a control on a blank line', '\u000B', 'non-printable character'],
		['a noncharacter', 'license: a\uFFFE', 'non-printable character'],
		['a tab on its own line', '\t', 'allows only plain keys'],
		['a line separator', 'license: a\u2028b', 'non-printable character'],
		['a delimiter inside a value', 'license: "a --- b"', 'must not contain ---'],
	])('rejects %s, which the reference validator may not read', (_, extra, reason) => {
		const problems = check(skill(`${frontmatter}\n${extra}`))

		expect(problems.map((problem) => problem.reason).join('; ')).toContain(reason)
	})

	it('rejects a frontmatter written as one flow mapping', () => {
		expect(check(skill('{name: stockpot-demo, description: A guide.}'))).toMatchObject([
			{
				reason: 'frontmatter allows only plain keys, one-line or block values and metadata entries',
			},
		])
	})

	it('accepts block descriptions with blank lines', () => {
		expect(check(skill('name: stockpot-demo\ndescription: >-\n  A guide.\n\n  More: {x}'))).toEqual(
			[],
		)
	})

	it.each([
		'https://github.com/MrStnr21/stockpot/blob/main/docs/lost.md',
		'See https://github.com/MrStnr21/stockpot/blob/main/docs/lost.md.',
	])('checks the bare address in %s', (line) => {
		expect(check(skill(frontmatter, `${body}\n${line}`))).toMatchObject([
			{ source: path, line: 12 },
		])
	})

	it.each([
		"[Guide](../../docs/guide.md 'Title')",
		'[Guide](../../docs/guide.md (Title))',
		'<a href=../../docs/guide.md>Guide</a>',
		'<A HREF = "../../docs/guide.md">Guide</A>',
		String.raw`[a \] b](../../docs/guide.md)`,
		'[a [b [c]]](../../docs/guide.md)',
		'> [guide]: ../../docs/guide.md',
	])('rejects the relative link %s', (link) => {
		expect(check(skill(frontmatter, `${body}\n${link}`))).toContainEqual({
			source: path,
			line: 12,
			reason: 'relative or unsupported link: ../../docs/guide.md',
		})
	})

	it('keeps a byte order mark and refuses bytes that are not UTF-8', () => {
		const marked = new TextEncoder().encode(`\uFEFF${skill()}`)

		expect(check(decodeSkill(marked.buffer))).toMatchObject([
			{ reason: 'frontmatter must open and close with a --- line' },
		])
		expect(() => decodeSkill(new Uint8Array([0xff]).buffer)).toThrow()
	})

	it('reports a different copy of the safety block', () => {
		const sibling = 'skills/stockpot-other/SKILL.md'

		const other = skill(
			frontmatter.replace('stockpot-demo', 'stockpot-other'),
			body.replace('keys', 'tokens'),
		)

		const demo = skill()

		expect(
			findSkillProblems(
				new Map([
					[path, demo],
					[sibling, other],
					[guide, '## First run'],
				]),
				new Set([path, sibling, guide]),
			),
		).toEqual([{ source: sibling, line: 7, reason: `safety block differs from ${path}` }])
	})
})
