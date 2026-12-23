// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { $, serve, spawn, write } from 'bun'
import { spyOn } from 'bun:test'
import { platform } from 'node:os'

import { POST } from '#/pages/api/notes'
import * as instance from '#/server/db/instance'
import { notes } from '#/server/db/schema/notes'

import { sendThroughMiddleware, signedInInstance } from './auth'
import { createTestDb } from './db'

const script = `${import.meta.dir}/../../shortcuts/save-to-stockpot.sh`

export interface Pairing {
	readonly origin: string
	readonly token: string
}

export interface NotesInstance extends Pairing {
	readonly notes: () => (typeof notes.$inferSelect)[]
	readonly revoke: () => boolean
	readonly stop: () => Promise<void>
}

/** The notes route on a loopback port, behind the middleware, with one paired device. */
export async function createNotesInstance(): Promise<NotesInstance> {
	const { db } = await createTestDb()
	const { auth } = signedInInstance(db, 'http://127.0.0.1')
	const { device, token } = auth.devices.create('Mac')

	spyOn(instance, 'instanceDb').mockResolvedValue(db)

	const server = serve({
		hostname: '127.0.0.1',
		port: 0,
		fetch: async (request) =>
			sendThroughMiddleware({ auth, publicOrigin: 'http://127.0.0.1' }, { request }, POST),
	})

	return {
		origin: server.url.origin,
		token,
		notes: () => db.select().from(notes).all(),
		revoke: () => auth.devices.revoke(device.id),
		stop: async () => server.stop(true),
	}
}

/*
 * Stand-ins for the commands that would touch the Mac: `security` answers with the pairing instead
 * of reading the Keychain, and `osascript` records a notification instead of showing it. macOS runs
 * its real JavaScript; elsewhere a fixed body stands in, so only macOS can check how text is read.
 */
async function writeCommands(directory: string) {
	const readsText =
		platform() === 'darwin'
			? 'exec /usr/bin/osascript "$@"'
			: 'cat >/dev/null; printf \'%s\' \'{"text":"Bun","source":"shortcut"}\'; exit'

	await write(
		`${directory}/security`,
		`#!/bin/sh
[ -n "$TEST_ORIGIN" ] || exit 44
case " $* " in
*' -w '*) printf '%s\\n' "$TEST_TOKEN" ;;
*) printf '    "acct"<blob>="%s"\\n' "$TEST_ORIGIN" ;;
esac
`,
	)
	await write(
		`${directory}/osascript`,
		`#!/bin/sh
case "$*" in *JavaScript*) ${readsText} ;; esac
printf '%s\\n' "$7" "$8" >"$TEST_DIRECTORY/notification"
`,
	)
	await $`chmod +x ${directory}/security ${directory}/osascript`
}

interface QuickActionResult {
	readonly exitCode: number
	/** What Automator shows in its alert when the action fails. */
	readonly alert: string
	readonly notification: string[]
}

/** Runs the Quick Action's script on `selection` and returns what the owner would see. */
export async function runQuickAction(
	selection: string,
	pairing?: Pairing,
): Promise<QuickActionResult> {
	const created = await $`mktemp -d`.text()
	const directory = created.trim()

	try {
		await writeCommands(directory)

		const run = spawn(['/bin/bash', script], {
			env: {
				PATH: `${directory}:/usr/bin:/bin`,
				TEST_DIRECTORY: directory,
				TEST_ORIGIN: pairing?.origin ?? '',
				TEST_TOKEN: pairing?.token ?? '',
			},
			stdin: new Blob([selection]),
			stdout: 'ignore',
			stderr: 'pipe',
		})

		const [exitCode, alert] = await Promise.all([run.exited, new Response(run.stderr).text()])
		const notification = await $`cat ${directory}/notification`.text()

		return { exitCode, alert, notification: notification.trim().split('\n') }
	} finally {
		await $`rm -rf ${directory}`
	}
}
