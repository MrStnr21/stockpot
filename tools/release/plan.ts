// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { argv, env, file, write } from 'bun'
import * as v from 'valibot'

const releaseTag =
	/^v(?<version>(?<major>0|[1-9][0-9]*)\.(?<minor>0|[1-9][0-9]*)\.(?<patch>0|[1-9][0-9]*)(?:-(?<channel>alpha|beta|rc)\.(?:0|[1-9][0-9]*))?)$/u

const imageName = /^ghcr\.io\/[a-z0-9]+(?:-[a-z0-9]+)*\/[a-z0-9]+(?:(?:[._]|__|-+)[a-z0-9]+)*$/u

const linkDefinition = /^ {0,3}\[[^\]]+\]:[ \t]*\S/u

const datedHeading = /^## \[(?<version>[^\]]+)\] - (?<date>\d{4}-\d{2}-\d{2})$/u

const unreleasedHeading = '## [Unreleased]'

const releaseSchema = v.object({
	tagName: v.pipe(v.string(), v.nonEmpty()),
	isPrerelease: v.boolean(),
	isDraft: v.optional(v.boolean()),
})

const releasesSchema = v.array(releaseSchema)

/** The About section shows this package's version. */
const appPackagePath = 'packages/app/package.json'

const appPackageSchema = v.object({ version: v.string() })

type Release = v.InferOutput<typeof releaseSchema>

interface ReleasePlanInput {
	tag: string
	image: string
	changelog: string
	releases: readonly Release[]
}

interface ReleasePlan {
	version: string
	prerelease: boolean
	latest: boolean
	tags: string
	notes: string
}

function parseTag(tag: string) {
	const groups = releaseTag.exec(tag)?.groups

	if (groups === undefined) {
		return null
	}

	const { version = '', major = '', minor = '', patch = '', channel } = groups

	return { version, major, minor, patch, prerelease: channel !== undefined }
}

type Version = NonNullable<ReturnType<typeof parseTag>>

function higherVersion(candidate: Version, current: Version) {
	for (const part of ['major', 'minor', 'patch'] as const) {
		if (candidate[part] !== current[part]) {
			return BigInt(candidate[part]) > BigInt(current[part])
		}
	}

	return false
}

function validDate(date: string) {
	const parsed = new Date(`${date}T00:00:00Z`)

	return (
		/^\d{4}-\d{2}-\d{2}$/u.test(date) &&
		!Number.isNaN(parsed.getTime()) &&
		parsed.toISOString().slice(0, 10) === date
	)
}

function sectionNotes(lines: string[], start: number) {
	const end = lines.findIndex(
		(line, index) => index > start && (line.startsWith('## ') || linkDefinition.test(line)),
	)

	const body = lines.slice(start + 1, end === -1 ? undefined : end)
	const first = body.findIndex((line) => line.trim() !== '')

	if (first === -1) {
		return ''
	}

	const last = body.findLastIndex((line) => line.trim() !== '')

	return body.slice(first, last + 1).join('\n')
}

function dryRunTag(changelog: string) {
	const lines = changelog.split(/\r?\n/u)
	const unreleased = lines.findIndex((line) => line.trimEnd() === unreleasedHeading)

	if (unreleased !== -1 && sectionNotes(lines, unreleased) !== '') {
		return 'v0.0.0-rc.0'
	}

	// Keep a Changelog puts the newest release first.
	for (const line of lines) {
		const { version = '', date = '' } = datedHeading.exec(line.trimEnd())?.groups ?? {}
		const tag = `v${version}`

		if (parseTag(tag)?.prerelease === false && validDate(date)) {
			return tag
		}
	}

	throw new Error('Dry run needs changelog notes in [Unreleased] or a dated release section')
}

function extractNotes(changelog: string, { version, prerelease }: Version) {
	const lines = changelog.split(/\r?\n/u)
	const prefix = `## [${version}] - `
	const heading = prerelease ? unreleasedHeading : `${prefix}YYYY-MM-DD`

	const start = lines.findIndex((line) => {
		const text = line.trimEnd()

		return prerelease
			? text === heading
			: text.startsWith(prefix) && validDate(text.slice(prefix.length))
	})

	if (start === -1) {
		throw new Error(`Missing changelog heading: ${heading}`)
	}

	const notes = sectionNotes(lines, start)

	if (notes === '') {
		throw new Error(`Empty changelog section: ${lines[start]}`)
	}

	return `${notes}\n`
}

export function createReleasePlan({
	tag,
	image,
	changelog,
	releases,
}: ReleasePlanInput): ReleasePlan {
	const current = parseTag(tag)

	if (!current) {
		throw new Error('Expected a release tag vX.Y.Z or vX.Y.Z-(alpha|beta|rc).N')
	}

	if (!imageName.test(image)) {
		throw new Error('Expected a lowercase GHCR image name ghcr.io/owner/repository')
	}

	const published = releases.filter((release) => release.isDraft !== true)

	if (published.some((release) => release.tagName === tag)) {
		throw new Error(`Release ${tag} is already published`)
	}

	const { version, major, minor, prerelease } = current
	const tags = [version]
	let latest = false

	if (!prerelease) {
		const higherStable = published
			.filter((release) => !release.isPrerelease)
			.flatMap(({ tagName }) => {
				const candidate = parseTag(tagName)

				return candidate && !candidate.prerelease && higherVersion(candidate, current)
					? [candidate]
					: []
			})

		if (!higherStable.some((release) => release.major === major && release.minor === minor)) {
			tags.push(`${major}.${minor}`)
		}

		if (major !== '0' && !higherStable.some((release) => release.major === major)) {
			tags.push(major)
		}

		latest = higherStable.length === 0

		if (latest) {
			tags.push('latest')
		}
	}

	return {
		version,
		prerelease,
		latest,
		tags: tags.map((value) => `${image}:${value}`).join(' '),
		notes: extractNotes(changelog, current),
	}
}

async function checkAppVersion(version: string) {
	const app = v.safeParse(appPackageSchema, await file(appPackagePath).json())

	if (!app.success) {
		throw new Error(`Expected a version in ${appPackagePath}`)
	}

	if (app.output.version !== version) {
		throw new Error(
			`Tag v${version} does not match version ${app.output.version} in ${appPackagePath}`,
		)
	}
}

async function main() {
	const [image = '', releasesPath = '', notesPath = '', mode, extra] = argv.slice(2)

	if (
		image === '' ||
		releasesPath === '' ||
		notesPath === '' ||
		(mode !== undefined && mode !== '--dry-run') ||
		extra !== undefined
	) {
		throw new Error(
			'Usage: bun tools/release/plan.ts <image> <releases.json> <notes.md> [--dry-run]',
		)
	}

	const [changelog, releasesJson] = await Promise.all([
		file('CHANGELOG.md').text(),
		file(releasesPath).text(),
	])

	const releases = v.safeParse(releasesSchema, JSON.parse(releasesJson))

	if (!releases.success) {
		throw new Error('Expected a release list with tagName and isPrerelease for each release')
	}

	const dryRun = mode === '--dry-run'

	const { version, prerelease, latest, tags, notes } = createReleasePlan({
		tag: dryRun ? dryRunTag(changelog) : (env.GITHUB_REF_NAME ?? ''),
		image,
		changelog,
		releases: releases.output,
	})

	if (dryRun) {
		console.error('Dry run: nothing is published, and the app version is not checked.')
	} else {
		await checkAppVersion(version)
	}

	await write(notesPath, notes)
	console.log(`version=${version}\nprerelease=${prerelease}\nlatest=${latest}\ntags=${tags}`)
}

if (import.meta.main) {
	try {
		await main()
	} catch (error) {
		const message = error instanceof Error ? error.message : 'Could not create the release plan'
		console.error(`Release plan: ${message}`)
		process.exit(1)
	}
}
