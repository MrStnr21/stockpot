// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { file } from 'bun'
import { posix } from 'node:path'

import {
	findBrokenLinks,
	linksOf,
	readTrackedMarkdown,
	type TrackedMarkdown,
} from '../docs/check-links.ts'
import { frontmatterProblems } from './frontmatter.ts'

const skillPath = /^skills\/(?<directory>[^/]+)\/SKILL\.md$/u

const allowedLink = /^(?:https?:|mailto:|#)/iu

const mainBlob = 'https://github.com/MrStnr21/stockpot/blob/main/'

const repositoryLink =
	/^https?:\/\/(?:github\.com\/MrStnr21\/stockpot\/blob(?:\/|$)|raw\.githubusercontent\.com\/MrStnr21\/stockpot(?:\/|$))/iu

const safetyStart = '<!-- stockpot-safety:start -->'

const safetyEnd = '<!-- stockpot-safety:end -->'

interface SkillProblem {
	source: string
	line: number
	reason: string
}

type Report = (line: number, reason: string) => void

interface SkillBody {
	offset: number
	body: string
	lines: string[]
	rawLines: string[]
}

function reporter(problems: SkillProblem[], source: string): Report {
	return (line, reason) => {
		problems.push({ source, line, reason })
	}
}

function readSkill(markdown: string, directory: string, report: Report): SkillBody | null {
	const rawLines = markdown.split('\n')
	const lines = rawLines.map((line) => line.replace(/\r$/u, ''))
	const closing = lines.indexOf('---', 1)

	if (lines[0] !== '---' || closing === -1) {
		report(1, 'frontmatter must open and close with a --- line')

		return null
	}

	for (const reason of frontmatterProblems(lines.slice(1, closing), directory)) {
		report(1, reason)
	}

	const offset = closing + 1
	const body = lines.slice(offset).join('\n')

	if (body.trim() === '') {
		report(offset + 1, 'body is empty')
	}

	if (body.replace(/\n$/u, '').split('\n').length > 500 || body.length > 20_000) {
		report(offset + 1, 'body exceeds 500 lines or 20000 characters')
	}

	return { offset, body, lines, rawLines }
}

function readSafetyBlock({ lines, rawLines, offset }: SkillBody, report: Report) {
	const start = lines.indexOf(safetyStart, offset)
	const end = lines.indexOf(safetyEnd, offset)

	if (
		start === -1 ||
		end <= start + 1 ||
		start !== lines.lastIndexOf(safetyStart) ||
		end !== lines.lastIndexOf(safetyEnd)
	) {
		report(offset + 1, 'expected one complete safety block')

		return null
	}

	const text = rawLines.slice(start + 1, end).join('\n')

	if (text.trim() === '') {
		report(start + 1, 'expected one complete safety block')

		return null
	}

	return { line: start + 1, text }
}

function repositoryLinks(
	{ body, lines, offset }: SkillBody,
	{ documents, files }: TrackedMarkdown,
	report: Report,
) {
	// Keep the source lines when sending canonical repository links to the docs checker.
	const linkLines = lines.map(() => '')

	for (const { line, target } of linksOf(body, true)) {
		const sourceLine = offset + line

		if (!allowedLink.test(target)) {
			report(sourceLine, `relative or unsupported link: ${target}`)
		} else if (target.startsWith(mainBlob)) {
			const relative = target.slice(mainBlob.length)
			const [path = ''] = relative.split(/[#?]/u, 1)
			const [, anchor = ''] = relative.split('#', 2)

			if (!files.has(path)) {
				report(sourceLine, `${target} (not a tracked file)`)
			} else if (anchor !== '' && !documents.has(path)) {
				report(sourceLine, `no heading or anchor #${anchor} in ${path}`)
			} else {
				linkLines[sourceLine - 1] += ` [link](</${relative}>)`
			}
		} else if (repositoryLink.test(target)) {
			report(sourceLine, `use a GitHub blob/main link: ${target}`)
		}
	}

	return linkLines.join('\n')
}

/** Validate tracked skill files against the tracked Markdown and their sibling skills. */
export function findSkillProblems(
	documents: ReadonlyMap<string, string>,
	files: ReadonlySet<string>,
): SkillProblem[] {
	const problems: SkillProblem[] = []
	const linkSources = new Map<string, string>()
	let firstSafety: { source: string; text: string } | undefined
	let skillCount = 0

	for (const source of files) {
		if (!source.startsWith('skills/')) {
			continue
		}

		const report = reporter(problems, source)

		const directory = skillPath.exec(source)?.groups?.directory

		if (directory === undefined) {
			report(1, 'expected skills/<dir>/SKILL.md')
			continue
		}

		skillCount += 1
		const skill = readSkill(documents.get(source) ?? '', directory, report)

		if (skill === null) {
			continue
		}

		const safety = readSafetyBlock(skill, report)

		if (safety !== null) {
			firstSafety ??= { source, text: safety.text }

			if (safety.text !== firstSafety.text) {
				report(safety.line, `safety block differs from ${firstSafety.source}`)
			}
		}

		linkSources.set(source, repositoryLinks(skill, { documents, files }, report))
	}

	if (skillCount === 0) {
		problems.push({ source: 'skills/', line: 1, reason: 'no skills found' })
	}

	return [...problems, ...findBrokenLinks(documents, files, linkSources)]
}

/**
 * A skill's text as a strict reader gets it: a byte order mark stays, so the first line is no longer
 * ---, and bytes that are not UTF-8 throw instead of being replaced.
 */
export function decodeSkill(bytes: ArrayBuffer): string {
	return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes)
}

async function readSkillFile(root: string, path: string) {
	const bytes = await file(posix.join(root, path)).arrayBuffer()

	return [path, decodeSkill(bytes)] as const
}

async function main() {
	const root = posix.join(import.meta.dir, '../..')
	const { documents, files } = await readTrackedMarkdown(root)

	const skills = await Promise.all(
		[...files].flatMap((path) => (skillPath.test(path) ? [readSkillFile(root, path)] : [])),
	)

	const problems = findSkillProblems(new Map([...documents, ...skills]), files)

	if (problems.length > 0) {
		console.error(
			problems.map(({ source, line, reason }) => `${source}:${line}: ${reason}`).join('\n'),
		)
		process.exitCode = 1

		return
	}

	console.log(`${skills.length} Agent Skills validate.`)
}

if (import.meta.main) {
	await main()
}
