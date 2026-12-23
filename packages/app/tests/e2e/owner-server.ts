// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { $, env, spawn } from 'bun'
import { Database } from 'bun:sqlite'
import { dirname } from 'node:path'
import { expect, type Page } from '@playwright/test'

/** Resolves with the first setup code once the server listens, and records later codes too. */
function readSetupLog(stdout: ReadableStream<Uint8Array>) {
	const { promise, resolve, reject } = Promise.withResolvers<string>()
	const decoder = new TextDecoder()
	const codes = new Set<string>()
	let log = ''

	async function drain() {
		for await (const chunk of stdout) {
			log += decoder.decode(chunk, { stream: true })

			for (const [match] of log.matchAll(/(?<=setup code )[\dA-Z-]{19}(?=\.)/gu)) {
				codes.add(match)
			}

			const code = codes.values().next().value

			if (code !== undefined && log.includes('Server listening')) {
				resolve(code)
			}
		}

		reject(new Error('The server stopped before it was ready with a setup code.'))
	}

	drain().catch(reject)

	return { ready: promise, setupCodes: (): readonly string[] => [...codes] }
}

interface OwnerServer {
	readonly origin: string
	readonly startServer: (
		configFile: string,
		environment?: Record<string, string>,
	) => Promise<{
		code: string
		dataDir: string
		setupCodes: () => readonly string[]
		stop: () => Promise<void>
	}>
	readonly createOwner: (page: Page, code: string, password: string) => Promise<void>
	readonly signIn: (page: Page, password: string) => Promise<void>
}

/*
 * A server of its own, on a fresh data directory, so the owner it creates is gone after the spec.
 * Its port is the shared server's (playwright.config.ts) plus `offset`, so setting E2E_PORT moves
 * both; every spec file that starts one takes an offset no other uses.
 */
export function ownerServer(offset: number): OwnerServer {
	const port = `${Number(env.E2E_PORT ?? '4400') + offset}`

	const origin = `http://127.0.0.1:${port}`

	/** Starts the built server, as `bun run start` runs it, on an empty data directory. */
	async function startServer(configFile: string, environment: Record<string, string> = {}) {
		const created = await $`mktemp -d`.text()
		const directory = created.trim()

		// Bun would otherwise add a developer's `.env`, such as a real agent command, to the test server.
		const server = spawn(['bun', '--no-env-file', './dist/server/entry.mjs'], {
			cwd: dirname(configFile),
			env: {
				...environment,
				PATH: env.PATH,
				HOST: '127.0.0.1',
				PORT: port,
				STOCKPOT_PUBLIC_ORIGIN: origin,
				STOCKPOT_DATA_DIR: directory,
			},
			stdout: 'pipe',
			stderr: 'inherit',
		})

		async function stop() {
			server.kill()
			await server.exited
			await $`rm -rf ${directory}`
		}

		const { ready, setupCodes } = readSetupLog(server.stdout)

		return { code: await ready, dataDir: directory, setupCodes, stop }
	}

	/** Claims the instance on its setup page, finishes the first run at once and lands on Today, signed in. */
	async function createOwner(page: Page, code: string, password: string) {
		await page.goto(`${origin}/`)
		await expect(page).toHaveURL(`${origin}/setup`)
		await page.getByLabel('Setup code').fill(code)
		await page.getByLabel('Password', { exact: true }).fill(password)
		await page.getByLabel('Repeat the password').fill(password)
		await page.getByRole('button', { name: 'Create account' }).click()
		await expect(page).toHaveURL(`${origin}/onboarding`)
		await expect(page.getByRole('heading', { level: 1, name: 'Connect an engine' })).toBeVisible()
		await page.request.post(`${origin}/onboarding`, {
			form: { step: 'done', choice: 'done' },
			headers: { origin },
		})
		await page.goto(`${origin}/`)
		await expect(page).toHaveURL(`${origin}/`)
		await expect(page.getByRole('heading', { level: 1, name: 'Today' })).toBeVisible()
	}

	/** Signs the owner in and lands on Today. */
	async function signIn(page: Page, password: string) {
		await page.goto(`${origin}/signin`)
		await page.getByLabel('Password').fill(password)
		await page.getByRole('button', { name: 'Sign in' }).click()
		await expect(page).toHaveURL(`${origin}/`)
	}

	return { origin, startServer, createOwner, signIn }
}

/*
 * Puts the agent command first in the routing, so a server started with `STOCKPOT_AGENT_COMMAND`
 * suggests through it. There is no settings API yet; the server reads the routing on every call.
 */
export function routeToAgentCommand(dataDir: string): void {
	const routing = {
		categories: {},
		fallbackOrder: ['agent-command', 'gemini', 'openai-compatible'],
	}

	const db = new Database(`${dataDir}/stockpot.db`)

	try {
		db.run('PRAGMA busy_timeout = 5000')
		db.run(
			`INSERT INTO settings (key, value, updated_at) VALUES ('routing', ?1, ?2)
			ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
			[JSON.stringify(routing), Date.now()],
		)
	} finally {
		db.close()
	}
}
