// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { $, env, write } from 'bun'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'bun:test'
import { join } from 'node:path'

const script = join(import.meta.dir, '../../deploy/macos/update.sh')

// Stand-ins on the PATH: the build does nothing, and launchd knows no agent, so no real service is
// touched. macOS has its own ln -h and mv -h; elsewhere these translate them to the GNU options.
const stubs = {
	bun: 'exit 0',
	launchctl: 'exit 1',
	...(process.platform !== 'darwin' && {
		ln: '[ "$1" = -sfh ] && shift && exec /bin/ln -sfn "$@"',
		mv: '[ "$1" = -fh ] && shift && exec /bin/mv -fT "$@"; exec /bin/mv "$@"',
	}),
}

async function temporaryDirectory() {
	const directory = await $`mktemp -d`.text()

	return directory.trim()
}

describe('deploy/macos/update.sh', () => {
	let bin: string
	let root: string
	let repo: string
	let scriptEnv: NodeJS.Dict<string>

	// Written once: macOS checks every new executable on its first run, which takes a while.
	beforeAll(async () => {
		bin = await temporaryDirectory()

		await Promise.all(
			Object.entries(stubs).map(async ([name, body]) =>
				write(join(bin, name), `#!/bin/sh\n${body}\n`),
			),
		)
		await $`chmod -R u+x ${bin}`
	})

	afterAll(async () => {
		await $`rm -rf ${bin}`
	})

	beforeEach(async () => {
		root = await temporaryDirectory()
		repo = join(root, 'repo')
		scriptEnv = {
			PATH: `${bin}:${env.PATH ?? ''}`,
			HOME: root,
			GIT_CONFIG_GLOBAL: '/dev/null',
			GIT_CONFIG_NOSYSTEM: '1',
			STOCKPOT_HOME: join(root, 'home'),
			STOCKPOT_LOG_DIR: join(root, 'logs'),
			STOCKPOT_LABEL: 'local.stockpot-update-spec',
			STOCKPOT_REPO: repo,
		}

		await $`mkdir ${join(root, 'home')}`
		await write(join(repo, 'deploy/macos/run.sh'), '')
		await git('init', '-q')
		await git('add', '.')
		await git('-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '-qm', 'Release')
	})

	afterEach(async () => {
		await $`rm -rf ${root}`
	})

	async function git(...args: string[]) {
		await $`git -C ${repo} ${args}`.env(scriptEnv).quiet()
	}

	async function tag(...tags: string[]) {
		const commit = await $`git -C ${repo} rev-parse HEAD`.env(scriptEnv).text()
		await Promise.all(tags.map(async (name) => write(join(repo, '.git/refs/tags', name), commit)))
	}

	async function update(...args: string[]) {
		const result = await $`sh ${script} ${args}`.env(scriptEnv).quiet().nothrow()
		const link = await $`readlink ${join(root, 'home/current')}`.quiet().nothrow()

		return {
			exitCode: result.exitCode,
			stderr: result.stderr.toString(),
			// The link is releases/<tag>-<12 characters of the commit>
			current: link
				.text()
				.trim()
				.replace(/^releases\//u, '')
				.replace(/-[0-9a-f]{12}$/u, ''),
		}
	}

	it('keeps a stable install on stable when its release candidate is also tagged', async () => {
		await tag('v0.1.0-rc.1', 'v0.1.0')
		await update('v0.1.0')

		expect(await update()).toMatchObject({ exitCode: 0, current: 'v0.1.0' })
	})

	it('moves a release candidate to the stable release', async () => {
		await tag('v0.1.0-rc.1')
		expect(await update()).toMatchObject({ exitCode: 0, current: 'v0.1.0-rc.1' })

		await tag('v0.1.0')
		expect(await update()).toMatchObject({ exitCode: 0, current: 'v0.1.0' })
	})

	it('installs a newer prerelease only when it is named', async () => {
		await tag('v0.1.0', 'v0.2.0-rc.1')

		expect(await update()).toMatchObject({ exitCode: 0, current: 'v0.1.0' })
		expect(await update('v0.2.0-rc.1')).toMatchObject({ exitCode: 0, current: 'v0.2.0-rc.1' })
	})

	it.each([
		['the highest stable version by number', 'v0.10.0', ['v0.9.1', 'v0.10.0', 'v0.2.10']],
		['a prerelease by number', 'v0.1.0-rc.10', ['v0.1.0-rc.2', 'v0.1.0-rc.10', 'v0.1.0-rc.9']],
		['rc over beta over alpha', 'v0.1.0-rc.0', ['v0.1.0-beta.9', 'v0.1.0-rc.0', 'v0.1.0-alpha.10']],
		[
			'a prerelease version before its channel',
			'v0.2.0-alpha.1',
			['v0.1.0-rc.1', 'v0.2.0-alpha.1'],
		],
		[
			'only tags the release planner accepts',
			'v0.1.0',
			['v0.1.0', 'v1', 'v1.0', 'v01.0.0', 'v1.0.0.1', 'v1.0.0+build.1', 'v1.0.0-rc.01', 'x/v1.0.0'],
		],
	])('picks %s', async (_, expected, tags) => {
		await tag(...tags)

		expect(await update()).toMatchObject({ exitCode: 0, current: expected })
	})

	it.each([
		['no tags', []],
		['no release tags', ['vnext', 'v1.0.0-preview.1']],
	])('fails and installs nothing with %s', async (_, tags) => {
		await tag(...tags)

		const result = await update()

		expect(result).toMatchObject({ exitCode: 1, current: '' })
		expect(result.stderr).toContain('has no release tag yet')
	})
})
