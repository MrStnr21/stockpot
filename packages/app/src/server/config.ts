// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { env } from 'bun'
import { resolve } from 'node:path'
import * as v from 'valibot'

/*
 * The environment, validated once when the server starts: what an instance needs before it can
 * open its database or answer a request. Everything the owner changes in the app lives in settings
 * instead (src/features/settings/server.ts). The variables are listed in docs/configure.md.
 */

export interface Config {
	/** Absolute path of the folder that holds the database. */
	readonly dataDir: string
	/** The port the server listens on; the Node adapter reads the same `PORT`. */
	readonly port: number
	/** The address the owner opens the app at, such as `https://stockpot.example.ts.net`. */
	readonly publicOrigin: string
	/** Where the source of this instance is published, as AGPL-3.0 section 13 asks. */
	readonly sourceUrl: string
	/**
	 * The command line that runs the owner's agent (the agent command engine), or `null` when that
	 * engine is not configured. It is set here and never in settings: a shell command that could be
	 * edited over HTTP would turn any stolen session into shell access on the owner's machine, and
	 * stockpot must withstand the open internet (D6). Clients only learn whether it is set.
	 */
	readonly agentCommand: string | null
	/**
	 * The bearer token a scraper sends to read `/metrics`, or `null` when metrics are off and the
	 * route answers 404. Set in the environment, next to the scraper's own configuration.
	 */
	readonly metricsToken: string | null
	/** The environment-only credential for the Telegram bot, or `null` when the bot is off. */
	readonly telegramBotToken: string | null
	/** The Telegram user ids allowed to capture notes. An empty list enables setup with a token. */
	readonly telegramAllowedUsers: readonly number[]
}

const defaults = {
	STOCKPOT_DATA_DIR: 'data',
	PORT: '4321',
	STOCKPOT_SOURCE_URL: 'https://github.com/MrStnr21/stockpot',
}

function parseUrl(value: string) {
	return URL.canParse(value) ? new URL(value) : null
}

function isHttpUrl(url: URL | null) {
	return url !== null && (url.protocol === 'http:' || url.protocol === 'https:')
}

/** An origin: scheme, host and port, with nothing after them but an optional slash. */
function isOrigin(value: string) {
	const url = parseUrl(value)

	return (
		isHttpUrl(url) &&
		url?.pathname === '/' &&
		url.search === '' &&
		url.hash === '' &&
		url.username === '' &&
		url.password === ''
	)
}

const portMessage = 'must be a port number from 1 to 65535'

const port = v.pipe(
	v.string(),
	v.regex(/^\d+$/u, portMessage),
	v.transform(Number),
	v.minValue(1, portMessage),
	v.maxValue(65_535, portMessage),
)

const origin = v.pipe(
	v.string(),
	v.check(isOrigin, 'must be an http or https origin, such as https://stockpot.example.com'),
	v.transform((value) => new URL(value).origin),
)

const httpUrl = v.pipe(
	v.string(),
	v.check((value) => isHttpUrl(parseUrl(value)), 'must be an http or https URL'),
)

/* `/metrics` may face the open internet (D6) and has no backoff, so the token must be too long to
 * guess: at least 32 characters (`openssl rand -hex 32` prints 64). Printable ASCII without spaces,
 * so that it goes into an Authorization header as it is. */
const metricsToken = v.pipe(
	v.string(),
	v.minLength(32, 'must be at least 32 characters, such as the output of openssl rand -hex 32'),
	v.regex(/^[!-~]+$/u, 'must be printable ASCII without spaces'),
)

const telegramBotToken = v.pipe(
	v.string(),
	v.check(
		(value) => /^[0-9]{1,20}:[A-Za-z0-9_-]{20,100}$/u.test(value.trim()),
		'must be a Telegram bot token',
	),
	v.trim(),
)

const telegramAllowedUsers = v.pipe(
	v.string(),
	v.rawTransform(({ dataset, addIssue, NEVER }) => {
		const entries = dataset.value.trim().split(/\s*,\s*|\s+/u)
		const ids = entries.map(Number)

		if (
			entries.length > 20 ||
			entries.some((entry) => !/^[0-9]+$/u.test(entry)) ||
			ids.some((id) => id < 1 || id > 2 ** 52)
		) {
			addIssue({ message: 'must be up to 20 decimal Telegram user ids from 1 to 2^52' })

			return NEVER
		}

		return [...new Set(ids)]
	}),
)

const variables = v.object({
	STOCKPOT_DATA_DIR: v.optional(v.string(), defaults.STOCKPOT_DATA_DIR),
	PORT: v.optional(port, defaults.PORT),
	STOCKPOT_PUBLIC_ORIGIN: v.optional(origin),
	STOCKPOT_SOURCE_URL: v.optional(httpUrl, defaults.STOCKPOT_SOURCE_URL),
	STOCKPOT_AGENT_COMMAND: v.optional(v.string()),
	STOCKPOT_METRICS_TOKEN: v.optional(metricsToken),
	STOCKPOT_TELEGRAM_BOT_TOKEN: v.optional(telegramBotToken),
	STOCKPOT_TELEGRAM_ALLOWED_USERS: v.optional(telegramAllowedUsers),
})

function toConfig(environment: v.InferOutput<typeof variables>): Config {
	return {
		dataDir: resolve(environment.STOCKPOT_DATA_DIR),
		port: environment.PORT,
		publicOrigin: environment.STOCKPOT_PUBLIC_ORIGIN ?? `http://localhost:${environment.PORT}`,
		sourceUrl: environment.STOCKPOT_SOURCE_URL,
		agentCommand: environment.STOCKPOT_AGENT_COMMAND ?? null,
		metricsToken: environment.STOCKPOT_METRICS_TOKEN ?? null,
		telegramBotToken: environment.STOCKPOT_TELEGRAM_BOT_TOKEN ?? null,
		telegramAllowedUsers: environment.STOCKPOT_TELEGRAM_ALLOWED_USERS ?? [],
	}
}

const environmentSchema = v.pipe(variables, v.transform(toConfig))

export class ConfigError extends Error {
	public override readonly name = 'ConfigError'
}

/** One line per invalid variable. Only the value's length is shown, in case a secret went into it. */
function describeIssue(issue: v.BaseIssue<unknown>) {
	// oxlint-disable-next-line configg/prefer-template-coercion -- The input may be any type, and a template literal throws on a symbol.
	const { length } = String(issue.input)

	return `- ${v.getDotPath(issue) ?? 'environment'} ${issue.message}, got ${length} characters`
}

/**
 * Validates the environment. Empty variables count as unset, as compose files often leave them.
 * Throws a `ConfigError` that names every invalid variable.
 */
export function parseConfig(source: Readonly<Record<string, string | undefined>>): Config {
	const environment = Object.fromEntries(
		Object.entries(source).filter(([, value]) => value !== undefined && value.trim() !== ''),
	)

	if (environment.STOCKPOT_TELEGRAM_BOT_TOKEN === undefined) {
		delete environment.STOCKPOT_TELEGRAM_ALLOWED_USERS
	}

	const result = v.safeParse(environmentSchema, environment)

	if (result.success) {
		return result.output
	}

	const lines = result.issues.map(describeIssue).join('\n')

	throw new ConfigError(`stockpot cannot start: invalid environment.\n${lines}`)
}

function loadConfig(): Config {
	try {
		return parseConfig(env)
	} catch (error) {
		if (error instanceof ConfigError) {
			// oxlint-disable-next-line no-console -- Startup stops before any logger exists, so the owner reads this on the console.
			console.error(error.message)
			// oxlint-disable-next-line no-undef -- process is a Bun global; docs/guidelines/runtime.md allows process.exit.
			process.exit(1)
		}

		throw error
	}
}

/** The validated environment. An invalid one stops the process with a message naming each variable. */
export const config: Config = loadConfig()
