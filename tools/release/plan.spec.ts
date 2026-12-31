// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { $, file, write } from 'bun'
import { afterEach, beforeEach, describe, expect, it } from 'bun:test'
import { join } from 'node:path'

import { createReleasePlan } from './plan.ts'

const image = 'ghcr.io/example/stockpot'

function plan(tag: string, releases: Parameters<typeof createReleasePlan>[0]['releases'] = []) {
	const changelog = `## [Unreleased]\n\nPrerelease notes.\n\n## [${tag.slice(1)}] - 2028-02-29\n\nStable notes.\n`

	return createReleasePlan({ tag, releases, changelog, image })
}

function refs(...tags: string[]) {
	return tags.map((tag) => `${image}:${tag}`).join(' ')
}

describe('release plan', () => {
	describe('validates the version tag', () => {
		it.each(['v0.1.0', 'v0.1.0-rc.1', 'v1.2.3-beta.0', 'v1.2.3-alpha.0'])('accepts %s', (tag) => {
			expect(plan(tag).version).toBe(tag.slice(1))
		})

		it.each([
			'v0.1',
			'v0.1.0.1',
			'v01.1.0',
			'v0.1.0-rc',
			'v0.1.0-rc.01',
			'v0.1.0-RC1',
			'v0.1.0+build.1',
			'vnext',
			'v0.1.0\n',
		])('rejects %j', (tag) => {
			expect(() => plan(tag)).toThrow('Expected a release tag')
		})
	})

	describe('assigns image tags', () => {
		it('gives a release candidate only its exact version', () => {
			expect(plan('v0.1.0-rc.1')).toMatchObject({
				prerelease: true,
				latest: false,
				tags: refs('0.1.0-rc.1'),
			})
		})

		it('gives the first stable release the minor and latest aliases', () => {
			expect(plan('v0.1.0')).toMatchObject({
				prerelease: false,
				latest: true,
				tags: refs('0.1.0', '0.1', 'latest'),
			})
		})

		it('adds the major alias from 1.0', () => {
			expect(plan('v1.0.0').tags).toBe(refs('1.0.0', '1.0', '1', 'latest'))
		})

		it('moves only the minor alias for a patch on an older minor line', () => {
			expect(plan('v1.1.5', [{ tagName: 'v1.2.0', isPrerelease: false }])).toMatchObject({
				latest: false,
				tags: refs('1.1.5', '1.1'),
			})
		})

		it('keeps every alias on the higher patch on the same line', () => {
			expect(plan('v1.1.9', [{ tagName: 'v1.1.10', isPrerelease: false }])).toMatchObject({
				latest: false,
				tags: refs('1.1.9'),
			})
		})

		it('compares numeric components beyond the safe integer range', () => {
			expect(
				plan('v1.0.9007199254740992', [{ tagName: 'v1.0.9007199254740993', isPrerelease: false }])
					.tags,
			).toBe(refs('1.0.9007199254740992'))
		})

		it('lets a lower major update its aliases while latest stays on the higher major', () => {
			expect(plan('v1.2.0', [{ tagName: 'v2.0.0', isPrerelease: false }]).tags).toBe(
				refs('1.2.0', '1.2', '1'),
			)
		})

		it('ignores drafts, prereleases and non-version tags when assigning stable aliases', () => {
			const releases = [
				{ tagName: 'v0.1.0', isPrerelease: false, isDraft: true },
				{ tagName: 'v9.0.0', isPrerelease: false, isDraft: true },
				{ tagName: 'v9.0.0-rc.1', isPrerelease: true },
				{ tagName: 'v10.0.0', isPrerelease: true },
				{ tagName: 'archive', isPrerelease: false },
			]

			expect(plan('v0.1.0', releases).tags).toBe(refs('0.1.0', '0.1', 'latest'))
		})

		it.each([
			['v1.0.0', false],
			['v1.0.0-rc.1', true],
		])('refuses to rebuild published release %s', (tagName, isPrerelease) => {
			expect(() => plan(tagName, [{ tagName, isPrerelease }])).toThrow('is already published')
		})
	})

	describe('extracts changelog notes', () => {
		it('uses Unreleased for a prerelease and the version heading for stable', () => {
			expect([plan('v0.1.0-rc.1').notes, plan('v0.1.0').notes]).toEqual([
				'Prerelease notes.\n',
				'Stable notes.\n',
			])
		})

		it.each(['## [0.1.0]', '## [0.1.0] - 2026-2-02', '## [0.1.0] - 2026-02-29'])(
			'requires a valid date for a stable release (%s)',
			(heading) => {
				const changelog = `## [Unreleased]\n\nChanges.\n\n${heading}\n\nStable notes.\n`
				expect(() => createReleasePlan({ tag: 'v0.1.0', image, changelog, releases: [] })).toThrow(
					'Missing changelog heading: ## [0.1.0] - YYYY-MM-DD',
				)
			},
		)

		it('names the missing Unreleased heading', () => {
			const changelog = '# Changelog\n'
			expect(() =>
				createReleasePlan({ tag: 'v0.1.0-rc.1', image, changelog, releases: [] }),
			).toThrow('Missing changelog heading: ## [Unreleased]')
		})

		it('refuses a section with only whitespace before the next heading', () => {
			const changelog = '## [Unreleased]\n\t\n\n## [0.0.1] - 2026-12-01\n\nOlder notes.\n'
			expect(() =>
				createReleasePlan({ tag: 'v0.1.0-rc.1', image, changelog, releases: [] }),
			).toThrow('Empty changelog section: ## [Unreleased]')
		})

		it('keeps the Markdown body up to the first link reference in a CRLF changelog', () => {
			const changelog = [
				'## [Unreleased]',
				'',
				'### Added',
				'',
				'- A new feature.',
				'',
				'[Unreleased]: https://example.invalid/compare',
				'[0.0.1]: https://example.invalid/older',
			].join('\r\n')

			const release = createReleasePlan({ tag: 'v0.1.0-rc.1', image, changelog, releases: [] })

			expect(release.notes).toBe('### Added\n\n- A new feature.\n')
		})
	})

	describe('CLI', () => {
		const script = join(import.meta.dir, 'plan.ts')
		const notes = '### Added\n\nversion=another-value\n'
		const datedChangelog = `## [Unreleased]\n\n${notes}\n## [0.1.0] - 2026-12-02\n\nStable notes.\n`
		let root: string

		beforeEach(async () => {
			const created = await $`mktemp -d`.text()
			root = created.trim()
			await write(join(root, 'releases.json'), '[]')
			await write(join(root, 'CHANGELOG.md'), `## [Unreleased]\n\n${notes}`)
			await write(join(root, 'packages/app/package.json'), '{"version":"0.0.0-rc.0"}')
		})

		afterEach(async () => {
			await $`rm -rf ${root}`
		})

		async function writeRelease(version: string) {
			await write(join(root, 'packages/app/package.json'), JSON.stringify({ version }))
			await write(join(root, 'CHANGELOG.md'), datedChangelog)
		}

		it.each(['0.1.0', '0.1.0-rc.1'])('accepts tag v%s for the same version', async (version) => {
			await writeRelease(version)

			const result =
				await $`GITHUB_REF_NAME=${`v${version}`} bun ${script} ${image} releases.json notes.md`
					.cwd(root)
					.quiet()

			expect(result.text()).toContain(`version=${version}\n`)
		})

		it.each([
			['v0.1.0', '0.0.0'],
			['v0.1.0', '0.1.0-rc.1'],
			['v0.1.0-rc.1', '0.1.0-rc.2'],
		])('refuses tag %s for app version %s', async (tag, version) => {
			await writeRelease(version)

			const result = await $`GITHUB_REF_NAME=${tag} bun ${script} ${image} releases.json notes.md`
				.cwd(root)
				.quiet()
				.nothrow()

			expect(result.stderr.toString()).toContain(`Tag ${tag} does not match version ${version} in`)
			expect([result.exitCode, result.text(), await file(join(root, 'notes.md')).exists()]).toEqual(
				[1, '', false],
			)
		})

		it('prints only four one-line outputs and keeps the changelog body in the notes file', async () => {
			const result =
				await $`GITHUB_REF_NAME=v0.0.0-rc.0 bun ${script} ${image} releases.json notes.md`
					.cwd(root)
					.quiet()

			expect(result.text()).toBe(
				`version=0.0.0-rc.0\nprerelease=true\nlatest=false\ntags=${refs('0.0.0-rc.0')}\n`,
			)
			expect(await file(join(root, 'notes.md')).text()).toBe(notes)
		})

		it('uses the synthetic prerelease while Unreleased contains notes', async () => {
			await write(join(root, 'CHANGELOG.md'), datedChangelog)

			const result =
				await $`GITHUB_REF_NAME=not-a-tag bun ${script} ${image} releases.json notes.md --dry-run`
					.cwd(root)
					.quiet()

			expect(result.text()).toContain(`tags=${refs('0.0.0-rc.0')}\n`)
			expect(await file(join(root, 'notes.md')).text()).toBe(notes)
		})

		it('uses the newest dated release when Unreleased is empty', async () => {
			await write(
				join(root, 'CHANGELOG.md'),
				'## [Unreleased]\n\n## [0.2.0] - 2026-12-02\n\nNew notes.\n\n## [0.1.0] - 2026-12-01\n\nOld notes.\n',
			)

			const result = await $`bun ${script} ${image} releases.json notes.md --dry-run`
				.cwd(root)
				.quiet()

			expect(result.text()).toBe(
				`version=0.2.0\nprerelease=false\nlatest=true\ntags=${refs('0.2.0', '0.2', 'latest')}\n`,
			)
			expect(result.stderr.toString()).toContain('Dry run: nothing is published')
			expect(await file(join(root, 'notes.md')).text()).toBe('New notes.\n')
		})

		it('fails the dry run without Unreleased notes or a valid dated release', async () => {
			await write(
				join(root, 'CHANGELOG.md'),
				'## [Unreleased]\n\n## [0.2.0] - 2026-02-30\n\nInvalid date.\n',
			)

			const result = await $`bun ${script} ${image} releases.json notes.md --dry-run`
				.cwd(root)
				.quiet()
				.nothrow()

			expect(result.stderr.toString()).toContain('Dry run needs changelog notes')
			expect([result.exitCode, result.text(), await file(join(root, 'notes.md')).exists()]).toEqual(
				[1, '', false],
			)
		})

		it('produces no notes or outputs for an image name containing a newline', async () => {
			const unsafeImage = `${image}\nlatest=true`

			const result =
				await $`GITHUB_REF_NAME=v0.0.0-rc.0 bun ${script} ${unsafeImage} releases.json notes.md`
					.cwd(root)
					.quiet()
					.nothrow()

			expect([result.exitCode, result.text(), await file(join(root, 'notes.md')).exists()]).toEqual(
				[1, '', false],
			)
		})

		it('fails when the release list is malformed', async () => {
			await write(join(root, 'releases.json'), '[{"tagName":"v0.0.0"}]')

			const result =
				await $`GITHUB_REF_NAME=v0.0.0-rc.0 bun ${script} ${image} releases.json notes.md`
					.cwd(root)
					.quiet()
					.nothrow()

			expect(result.stderr.toString()).toContain('Expected a release list')
			expect([result.exitCode, result.text(), await file(join(root, 'notes.md')).exists()]).toEqual(
				[1, '', false],
			)
		})
	})
})
