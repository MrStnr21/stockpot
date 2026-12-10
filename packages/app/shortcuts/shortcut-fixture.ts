// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { file } from 'bun'
import { parse, string } from 'valibot'

import { array, dict, readPlist } from './read-plist'
import type { PlistDictionary } from './render'

export const xml = await file(new URL('add-to-stockpot.shortcut.plist', import.meta.url)).text()

export const workflow = readPlist(xml)

export const actions = array(workflow.WFWorkflowActions).map((value) => {
	const entry = dict(value)

	return {
		id: parse(string(), entry.WFWorkflowActionIdentifier).replace(/^is\.workflow\.actions\./u, ''),
		parameters: dict(entry.WFWorkflowActionParameters),
	}
})

export const ids = actions.map(({ id }) => id)

export function named(name: string): PlistDictionary {
	const entry = actions.find(({ parameters }) => parameters.CustomOutputName === name)

	if (entry === undefined) {
		throw new Error(`Missing Shortcut action output ${name}`)
	}

	return entry.parameters
}

export function actionOutput(name: string): PlistDictionary {
	return { Type: 'ActionOutput', OutputName: name, OutputUUID: parse(string(), named(name).UUID) }
}
