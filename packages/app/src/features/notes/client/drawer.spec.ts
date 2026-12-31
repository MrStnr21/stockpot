// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { beforeEach, describe, expect, it } from 'bun:test'

import { Drawer } from './drawer.svelte'

describe('Drawer', () => {
	let entries: unknown[]
	let pinned: boolean
	let closed: number
	let drawer: Drawer

	beforeEach(() => {
		entries = [null]
		pinned = false
		closed = 0
		drawer = new Drawer({
			history: {
				get state() {
					return entries.at(-1)
				},
				pushState: (state) => {
					entries.push(state)
				},
				back: () => {
					entries.pop()
				},
			},
			isPinned: () => pinned,
			onClosed: () => {
				closed += 1
			},
		})
	})

	it('opens on a history entry of its own, once', () => {
		drawer.open()
		drawer.open()

		expect([drawer.isOpen, entries]).toEqual([true, [null, { drawer: true }]])
	})

	it('goes back to close, and closes once the entry behind it is current', () => {
		drawer.open()
		drawer.close()

		expect([drawer.isOpen, entries, closed]).toEqual([true, [null], 0])

		drawer.follow()
		drawer.follow()

		expect([drawer.isOpen, closed]).toEqual([false, 1])
	})

	it('opens again on its entry, after a reload or forward', () => {
		entries.push({ drawer: true })
		drawer.follow()

		expect([drawer.isOpen, closed]).toEqual([true, 0])
	})

	it('opens on its own entry when the window narrows there, without another entry', () => {
		pinned = true
		entries.push({ drawer: true })
		drawer.follow()
		pinned = false
		drawer.resized()
		drawer.open()

		expect([drawer.isOpen, entries]).toEqual([true, [null, { drawer: true }]])
	})

	it('has no drawer while the sidebar stays on the page', () => {
		drawer.open()
		pinned = true
		drawer.resized()
		drawer.follow()
		drawer.open()

		expect([drawer.isOpen, entries, closed]).toEqual([false, [null], 1])
	})
})
