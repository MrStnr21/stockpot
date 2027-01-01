// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { describe, expect, it } from 'bun:test'
import { parse, string } from 'valibot'

import { actionOutput, actions, ids, named } from './shortcut-fixture'

/*
 * What the committed actions say happens when a run does not end in a save. How iOS itself reacts to
 * a cancelled menu, a dropped connection or a 401 is not simulated here; only an iPhone shows that.
 */

function testing(operand: string) {
	return actions.findIndex(({ parameters }) => parameters.WFConditionalActionString === operand)
}

describe('Shortcut runs that do not save', () => {
	it('writes the clipboard once, before its only request', () => {
		expect(ids.filter((id) => id === 'setclipboard')).toHaveLength(1)
		expect(ids.filter((id) => id === 'downloadurl')).toHaveLength(1)
		expect(ids.indexOf('setclipboard')).toBeLessThan(ids.indexOf('downloadurl'))
	})

	it('stops on a cancelled menu before it reads or sends a step', () => {
		const choice = ids.indexOf('choosefromlist')
		const [cancelled, stop, end] = actions.slice(choice + 1, choice + 4)

		// 101 is "does not have any value".
		expect(cancelled.parameters).toMatchObject({
			WFControlFlowMode: 0,
			WFCondition: 101,
			WFInput: { Variable: { Value: actionOutput('Chosen item') } },
		})
		expect(stop.id).toBe('exit')
		expect(end.parameters).toEqual({
			GroupingIdentifier: cancelled.parameters.GroupingIdentifier,
			WFControlFlowMode: 2,
		})
	})

	it('looks a dotted label up under a key with middle dots', () => {
		const { WFReplaceTextFind, WFReplaceTextReplace } = named('Menu key')
		const find = parse(string(), WFReplaceTextFind)
		const replacement = parse(string(), WFReplaceTextReplace)

		// The route's spec saves through this same key.
		expect('Node.js 22.1'.replaceAll(find, replacement)).toBe('Node·js 22·1')
	})

	it('shows the connection banner for a reply with neither a kind nor an error', () => {
		const hasKind = actions[testing('kind')].parameters
		const hasError = testing('error')

		const [, otherwise, end] = actions.flatMap(({ parameters }, index) =>
			parameters.GroupingIdentifier === hasKind.GroupingIdentifier ? [index] : [],
		)

		expect(hasKind).toMatchObject({
			WFControlFlowMode: 0,
			WFCondition: 99,
			WFInput: { Variable: { Value: actionOutput('Response keys') } },
		})
		expect(hasError).toBe(otherwise + 1)
		expect(actions.slice(end - 3, end)).toMatchObject([
			{
				id: 'conditional',
				parameters: {
					GroupingIdentifier: actions[hasError].parameters.GroupingIdentifier,
					WFControlFlowMode: 2,
				},
			},
			{
				id: 'notification',
				parameters: { WFNotificationActionTitle: 'Can’t reach your server' },
			},
			{ id: 'exit' },
		])
	})
})
