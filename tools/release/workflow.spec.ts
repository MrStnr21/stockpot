// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { $, env, file, write, YAML } from 'bun'
import { afterEach, beforeEach, describe, expect, it } from 'bun:test'
import { join } from 'node:path'
import * as v from 'valibot'

const repository = join(import.meta.dir, '../..')

const bashMajor = Number(await $`bash -c 'echo $BASH_VERSINFO'`.text())

const stepSchema = v.object({ id: v.optional(v.string()), run: v.optional(v.string()) })

const planSchema = v.object({ steps: v.array(stepSchema) })

const workflowSchema = v.object({
	env: v.object({ RELEASE_FINGERPRINT: v.string() }),
	jobs: v.object({ plan: planSchema }),
})

// The step uses Bash 4 syntax; macOS ships Bash 3.2.
describe.skipIf(bashMajor < 4)('release workflow', () => {
	let root: string

	beforeEach(async () => {
		const created = await $`mktemp -d`.text()
		root = created.trim()
		await $`ln -s ${join(repository, 'tools')} ${join(root, 'tools')}`
		await write(join(root, 'releases.json'), '[]')
		await write(join(root, 'CHANGELOG.md'), '## [Unreleased]\n\nNotes.\n')
		await write(join(root, 'packages/app/package.json'), '{"version":"0.1.0-rc.1"}')
	})

	afterEach(async () => {
		await $`rm -rf ${root}`
	})

	async function runPlanStep(event: string, ref: string) {
		const source = await file(join(repository, '.github/workflows/release.yml')).text()
		const workflow = v.parse(workflowSchema, YAML.parse(source))

		const step = workflow.jobs.plan.steps.find(({ id }) => id === 'plan')

		const result = await $`bash -c ${step?.run ?? 'exit 99'}`
			.cwd(root)
			.env({
				...env,
				RELEASE_FINGERPRINT: workflow.env.RELEASE_FINGERPRINT,
				GITHUB_EVENT_NAME: event,
				GITHUB_REF_NAME: ref,
				GITHUB_REPOSITORY: 'Example/stockpot',
				GITHUB_OUTPUT: join(root, 'output'),
				GITHUB_STEP_SUMMARY: join(root, 'summary'),
				RUNNER_TEMP: root,
			})
			.quiet()
			.nothrow()

		const output = file(join(root, 'output'))

		return {
			exitCode: result.exitCode,
			output: (await output.exists()) ? await output.text() : '',
		}
	}

	it('plans a tag push that matches the app version', async () => {
		const { exitCode, output } = await runPlanStep('push', 'v0.1.0-rc.1')

		expect(exitCode).toBe(0)
		expect(output).toContain('tags=ghcr.io/example/stockpot:0.1.0-rc.1\n')
	})

	it('stops a tag push that does not match the app version', async () => {
		expect(await runPlanStep('push', 'v0.1.0-rc.2')).toEqual({ exitCode: 1, output: '' })
	})

	it('previews a pull request without a matching version', async () => {
		const { exitCode, output } = await runPlanStep('pull_request', '229/merge')

		expect(exitCode).toBe(0)
		expect(output).toContain('tags=ghcr.io/example/stockpot:0.0.0-rc.0\n')
	})
})
