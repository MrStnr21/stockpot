// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

/* The history entries of the settings dialog: each remembers how far back the page behind it lies. */
import * as v from 'valibot'

/** Where a closed dialog leads when nothing is behind it. */
const homePath = '/'

/** How long a step back may take before its entry counts as gone. */
const stepBackMs = 1000

const entryDepth = v.pipe(v.number(), v.integer(), v.minValue(0))

const entry = v.object({
	/** How many settings entries lie between this one and the page behind, this one counted. */
	depth: entryDepth,
	/** The address of the page behind them, or `null` for settings that were loaded directly. */
	behind: v.nullable(v.string()),
})

const settingsEntry = v.object({ settings: entry })

export type SettingsEntry = v.InferOutput<typeof entry>

/** The entry on screen; settings that were loaded directly have none yet. */
export function currentEntry(): SettingsEntry {
	const parsed = v.safeParse(settingsEntry, history.state)

	return parsed.success ? parsed.output.settings : { depth: 0, behind: null }
}

export function pushEntry(settings: SettingsEntry, href: string): void {
	history.pushState({ settings }, '', href)
}

/** Goes back to the page behind the dialog, or home when there is none. */
export function leaveSettings(): void {
	const { depth, behind } = currentEntry()

	if (behind === null) {
		location.assign(homePath)

		return
	}

	// A browser keeps some 50 entries: a step back past the oldest does nothing, and says nothing.
	const stuck = setTimeout(() => {
		location.assign(behind)
	}, stepBackMs)

	for (const moved of ['popstate', 'pagehide']) {
		globalThis.addEventListener(
			moved,
			() => {
				clearTimeout(stuck)
			},
			{ once: true },
		)
	}

	history.go(-depth)
}
