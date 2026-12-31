// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { $, env, file, spawn } from 'bun'
import { dirname, join } from 'node:path'
import { faker } from '@faker-js/faker'
import { expect, test } from '@playwright/test'

import { ownerServer } from './owner-server'

const { origin, startServer, createOwner } = ownerServer(26)

test.describe('server process', () => {
	test('stops at the start with an error before any request when the environment is invalid', async () => {
		// The built server, as `bun run start` runs it; `bun run e2e` builds it first.
		const server = spawn(['bun', './dist/server/entry.mjs'], {
			cwd: dirname(test.info().config.configFile ?? ''),
			env: { PATH: env.PATH, PORT: '4401', STOCKPOT_PUBLIC_ORIGIN: 'not-an-origin' },
			stdout: 'ignore',
			stderr: 'pipe',
			// A server that keeps running is stopped here and fails the exit code check below.
			timeout: 10_000,
		})

		const stderr = await new Response(server.stderr).text()

		await server.exited

		expect(server.signalCode).toBeNull()
		expect(server.exitCode).toBe(1)
		expect(stderr).toContain('- STOCKPOT_PUBLIC_ORIGIN must be an http or https origin')
	})

	test('leaves no agent behind that ignores SIGINT when it stops', async ({ page }) => {
		const created = await $`mktemp -d`.text()
		const directory = created.trim()
		const pidFile = join(directory, 'pid')

		const { code, stop } = await startServer(test.info().config.configFile ?? '', {
			STOCKPOT_AGENT_COMMAND: `sh -c 'trap "" INT; echo $$ > "$0"; while :; do sleep 1; done' '${pidFile}'`,
		})

		let pid = ''

		try {
			await createOwner(page, code, faker.internet.password({ length: 16 }))
			const headers = { origin }
			const data = { text: faker.lorem.word() }

			await page.request.post(`${origin}/api/notes`, { headers, data })
			// The first note of a fresh database.
			await page.request.post(`${origin}/api/notes/1/research`, { headers })
			await expect(async () => {
				const written = await file(pidFile).text()

				pid = written.trim()
				expect(pid).not.toBe('')
			}).toPass({ timeout: 10_000 })
		} finally {
			await stop()
			await $`rm -rf ${directory}`
		}

		const probe = await $`kill -0 ${pid}`.nothrow().quiet()

		expect(probe.exitCode).not.toBe(0)
	})
})
