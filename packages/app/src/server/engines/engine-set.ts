// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import type { Db } from '#/server/db/client'

import { createAgentCommandEngine, type SuggestEngineId } from './agent-cli'
import type { Engine } from './contract'
import { createGeminiEngine } from './gemini'
import { createOpenAiCompatibleEngine } from './openai-compatible'
import type { RouterSettings } from './router'
import type { EngineId } from './settings'

/** The engines of the process, each built once; the agent command has none when it is not set. */
export type EngineSet = Readonly<Record<EngineId, Engine | null>> &
	Readonly<Partial<Record<SuggestEngineId, Engine | null>>>

export interface EngineSetOptions {
	readonly db: Db
	/** Settings, read at every call so that a change applies to the next one. */
	readonly settings: () => RouterSettings
	/** The owner's agent command template, `config.agentCommand`. */
	readonly agentCommand: string | null
	/** The owner's command template for suggestions alone, `config.suggestCommand`. */
	readonly suggestCommand?: string | null
}

/**
 * Builds each engine once, so Gemini's per-model counters, seeded from `engine_runs`, hold across
 * calls. The suggest command gets an engine, and so a queue, of its own: a suggestion never waits for a
 * card. Throws when a command template cannot be parsed.
 */
export function createEngines({
	db,
	settings,
	agentCommand,
	suggestCommand = null,
}: EngineSetOptions): EngineSet {
	return {
		'agent-command':
			agentCommand === null ? null : createAgentCommandEngine({ command: agentCommand, db }),
		'suggest-command':
			suggestCommand === null
				? null
				: createAgentCommandEngine({ id: 'suggest-command', command: suggestCommand, db }),
		gemini: createGeminiEngine({ db, settings: () => settings().engines.gemini }),
		'openai-compatible': createOpenAiCompatibleEngine({
			db,
			settings: () => settings().engines['openai-compatible'],
		}),
	}
}
