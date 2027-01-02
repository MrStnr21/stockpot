// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { readSettings } from '#/features/settings/server'
import { config } from '#/server/config'
import type { Db } from '#/server/db/client'
import { instanceDb } from '#/server/db/instance'
import { createEngineTester, type EngineTester } from '#/server/engines/probe'
import {
	createEngines,
	createRouter,
	type EngineSet,
	type Router,
	type RouterSettings,
} from '#/server/engines/router'

/*
 * The router and the settings "Test" button share engines: Gemini counts both kinds of call
 * towards the same limits. Erase drops the counters seeded by the old owner's runs.
 */

interface EngineServices {
	readonly db: Db
	readonly settings: () => RouterSettings
	engines?: EngineSet
	router?: Router
	tester?: EngineTester
}

let thisProcess: EngineServices | undefined

async function engineServices(): Promise<EngineServices> {
	const db = await instanceDb()

	// The process has one database, but specs can swap it.
	if (thisProcess?.db !== db) {
		thisProcess = { db, settings: () => readSettings(db) }
	}

	return thisProcess
}

function currentEngines(services: EngineServices): EngineSet {
	const { db, settings } = services
	const { agentCommand, suggestCommand } = config
	services.engines ??= createEngines({ db, settings, agentCommand, suggestCommand })

	return services.engines
}

export async function instanceEngineSet(): Promise<EngineSet> {
	return currentEngines(await engineServices())
}

export async function instanceRouter(): Promise<Router> {
	const services = await engineServices()
	const { db, settings } = services
	services.router ??= createRouter({
		db,
		settings,
		agentCommand: config.agentCommand,
		suggestCommand: config.suggestCommand,
		build: () => currentEngines(services),
	})

	return services.router
}

/** The one engine tester of the process, so its guard holds across requests. */
export async function instanceEngineTester(): Promise<EngineTester> {
	const services = await engineServices()
	services.tester ??= createEngineTester({
		engines: () => currentEngines(services),
		settings: services.settings,
		agentCommand: config.agentCommand,
	})

	return services.tester
}

export function forgetInstanceEngines(): void {
	if (thisProcess !== undefined) {
		// The probe cooldown belongs to the process and fetches the rebuilt engines on its next call.
		delete thisProcess.router
		delete thisProcess.engines
	}
}
