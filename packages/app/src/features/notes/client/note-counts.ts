// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

/* The requests behind the filter counts. The latest one wins: an answer to an older one is dropped. */
import type { CountRow } from '../shared/types'
import type { NotesApi } from './notes-api'

export interface NoteCountsOptions {
	readonly api: Pick<NotesApi, 'counts'>
	readonly onChange: (counts: readonly CountRow[]) => void
	readonly onUnauthorized: () => void
}

export class NoteCounts {
	readonly #options: NoteCountsOptions

	#sequence = 0
	#controller: AbortController | null = null

	public constructor(options: NoteCountsOptions) {
		this.#options = options
	}

	public async load(): Promise<void> {
		this.stop()

		const sequence = this.#sequence
		const controller = new AbortController()

		this.#controller = controller

		const result = await this.#options.api.counts(controller.signal)

		if (sequence !== this.#sequence) {
			return
		}

		this.#controller = null

		if (result.kind === 'ok') {
			this.#options.onChange(result.value)
		} else if (result.kind === 'unauthorized') {
			this.#options.onUnauthorized()
		}
	}

	/** Like `load`, but nobody asked for it: it gives way to a `load`, and a failure changes nothing. */
	public async refresh(signal: AbortSignal): Promise<void> {
		// A `load` on its way may be counted already, or lost with the connection: it is sent again.
		if (this.#controller !== null) {
			this.load().catch(() => null)

			return
		}

		const sequence = this.#sequence
		const result = await this.#options.api.counts(signal)

		if (result.kind === 'ok' && !signal.aborted && sequence === this.#sequence) {
			this.#options.onChange(result.value)
		}
	}

	/** Aborts the request on its way; its answer no longer applies. */
	public stop(): void {
		this.#sequence += 1
		this.#controller?.abort()
		this.#controller = null
	}
}
