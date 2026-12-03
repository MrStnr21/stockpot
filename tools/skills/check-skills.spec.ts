// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { describe, expect, it } from 'bun:test'

import { findSkillProblems } from './check-skills.ts'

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
		['a repeated key', 'license: A\nlicense: B', 'frontmatter repeats a key'],
		['a flow mapping', 'metadata: {a: b}', 'must not use flow collections'],
		['an anchor', 'license: &id AGPL', 'must not use flow collections'],
		['a tag', 'license: !!str AGPL', 'must not use flow collections'],
		['a delimiter inside a value', 'license: "a --- b"', 'frontmatter must not contain ---'],
	])('rejects %s, which the reference validator cannot read', (_, extra, reason) => {
		const problems = check(skill(`${frontmatter}\n${extra}`))

		expect(problems.map((problem) => problem.reason).join('; ')).toContain(reason)
	})

	it.each([
		"[Guide](../../docs/guide.md 'Title')",
		'[Guide](../../docs/guide.md (Title))',
		'<a href=../../docs/guide.md>Guide</a>',
	])('rejects the relative link %s', (link) => {
		expect(check(skill(frontmatter, `${body}\n${link}`))).toContainEqual({
			source: path,
			line: 12,
			reason: 'relative or unsupported link: ../../docs/guide.md',
		})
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
