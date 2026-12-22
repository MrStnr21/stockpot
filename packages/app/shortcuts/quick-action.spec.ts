// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { file } from 'bun'
import { afterEach, beforeEach, describe, expect, it, mock } from 'bun:test'
import { platform } from 'node:os'
import { createNotesInstance, runQuickAction, type NotesInstance } from '#tests/setup/quick-action'

import { quickAction } from './quick-action'
import { render } from './render'

const saved = ['Saved to stockpot', 'Find it on the Notes tab.']

describe('Save to stockpot Quick Action', () => {
	let instance: NotesInstance

	beforeEach(async () => {
		instance = await createNotesInstance()
	})

	afterEach(async () => {
		await instance.stop()
		mock.restore()
	})

	it.each(Object.entries(quickAction))('matches the generated source: %s', async (path, root) => {
		expect(await file(new URL(path, import.meta.url)).text()).toBe(render(root))
	})

	it('saves the selected text, then says that a repeat joined the same note', async () => {
		const first = await runQuickAction('Bun', instance)
		const repeat = await runQuickAction('Bun', instance)

		expect(first).toEqual({ exitCode: 0, alert: '', notification: saved })
		expect(repeat.notification).toEqual([
			'Saved to stockpot',
			'Added to the note you saved earlier.',
		])
		expect(instance.notes()).toMatchObject([{ text: 'Bun', source: 'shortcut', categoryId: null }])
	})

	it('fails visibly once the device is revoked', async () => {
		instance.revoke()

		const { exitCode, alert, notification } = await runQuickAction('Bun', instance)

		expect(exitCode).toBe(1)
		expect(notification[0]).toBe('This Mac is signed out')
		expect(alert).toStartWith('This Mac is signed out. ')
		expect(instance.notes()).toEqual([])
	})

	it('says when the server cannot be reached or the Mac is not paired', async () => {
		await instance.stop()

		const [offline, unpaired] = await Promise.all([
			runQuickAction('Bun', instance),
			runQuickAction('Bun'),
		])

		expect([offline.exitCode, offline.notification[0]]).toEqual([1, 'Can’t reach your server'])
		expect([unpaired.exitCode, unpaired.notification[0]]).toEqual([1, 'This Mac is not paired'])
	})

	it.each([
		'http://stockpot.test',
		'https://owner@stockpot.test',
		'https://stockpot.test/path',
		'http://localhost.stockpot.test',
	])('refuses to send the token to %s', async (origin) => {
		const { exitCode, notification } = await runQuickAction('Bun', { ...instance, origin })

		expect([exitCode, notification[0]]).toEqual([1, 'The server address is not valid'])
	})

	// Reading the selection needs the JavaScript that ships with macOS.
	describe.skipIf(platform() !== 'darwin')('on macOS', () => {
		it('keeps quotes, line breaks and Unicode', async () => {
			const text = '“Идемпотентность” & <b>\n"a" \\ $HOME `id` 🧪'

			await runQuickAction(` ${text}\n`, instance)

			expect(instance.notes()).toMatchObject([{ text, context: null }])
		})

		it('moves text past the first 1,000 characters to the context without splitting an emoji', async () => {
			const start = 'a'.repeat(999)

			await runQuickAction(`${start}🧪${'b'.repeat(3998)}`, instance)

			expect(instance.notes()).toMatchObject([{ text: start, context: `🧪${'b'.repeat(3998)}` }])
		})

		it.each([
			[' \n', 'Select some text first.'],
			['a'.repeat(5001), 'Too long for one note. Select up to 5,000 characters.'],
		])('saves nothing for an empty or too long selection', async (selection, reason) => {
			const { exitCode, notification } = await runQuickAction(selection, instance)

			expect([exitCode, ...notification]).toEqual([1, 'Not saved', reason])
			expect(instance.notes()).toEqual([])
		})
	})
})
