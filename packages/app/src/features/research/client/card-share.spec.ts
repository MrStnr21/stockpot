// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { beforeEach, describe, expect, it, mock } from 'bun:test'

import { cardEn } from '#/lib/i18n/card-en'

import { canShareText, copyCard, shareCard, shareToast, type ShareDevice } from './card-share'

const card = { title: 'Term', text: '# Term' }

async function refuse(name: string): Promise<never> {
	throw new DOMException('No.', name)
}

describe('sharing a card', () => {
	const share = mock(async (_data: ShareData) => {
		await Promise.resolve()
	})

	const writeText = mock(async (_text: string) => {
		await Promise.resolve()
	})

	const copySelection = mock((_text: string) => true)
	const device: ShareDevice = { share, clipboard: { writeText }, copySelection }

	beforeEach(() => {
		share.mockClear()
		writeText.mockClear()
		copySelection.mockReset()
		copySelection.mockReturnValue(true)
	})

	describe('canShareText', () => {
		it.each([
			['no share sheet', { copySelection }, false],
			['a share sheet', device, true],
			['one that refuses text', { ...device, canShare: () => false }, false],
		] as const)('with %s', (_name, given, expected) => {
			expect(canShareText(given)).toBe(expected)
		})
	})

	describe('copyCard', () => {
		it('writes the text to the clipboard', async () => {
			expect(await copyCard(device, card)).toBe('copied')
			expect(writeText.mock.calls).toEqual([['# Term']])
			expect(copySelection).not.toHaveBeenCalled()
		})

		it('copies a selection on a page without the clipboard API', async () => {
			expect(await copyCard({ copySelection }, card)).toBe('copied')
			expect(copySelection.mock.calls).toEqual([['# Term']])
		})

		it('copies a selection when the clipboard is refused', async () => {
			const refused = { writeText: async () => refuse('NotAllowedError') }

			expect(await copyCard({ clipboard: refused, copySelection }, card)).toBe('copied')
		})

		it('says so when nothing could copy', async () => {
			copySelection.mockReturnValue(false)

			expect(await copyCard({ copySelection }, card)).toBe('copyFailed')
		})
	})

	describe('shareCard', () => {
		it('hands the share sheet the title and the text, and no address', async () => {
			expect(await shareCard(device, card)).toBe('shared')
			expect(share.mock.calls).toEqual([[{ title: 'Term', text: '# Term' }]])
			expect(writeText).not.toHaveBeenCalled()
		})

		it('copies nothing when the owner closes the share sheet', async () => {
			const closed = { ...device, share: async () => refuse('AbortError') }

			expect(await shareCard(closed, card)).toBe('dismissed')
			expect(writeText).not.toHaveBeenCalled()
		})

		it('copies the text when the share sheet fails', async () => {
			const failing = { ...device, share: async () => refuse('NotAllowedError') }

			expect(await shareCard(failing, card)).toBe('copiedInstead')
			expect(writeText).toHaveBeenCalledTimes(1)
		})

		it('says so when neither worked', async () => {
			copySelection.mockReturnValue(false)

			expect(await shareCard({ share: async () => refuse('DataError'), copySelection }, card)).toBe(
				'shareFailed',
			)
		})
	})

	describe('shareToast', () => {
		it.each([
			['shared', null],
			['dismissed', null],
			['copied', { title: 'Copied as Markdown', tone: 'default' }],
			[
				'copiedInstead',
				{ title: 'Couldn’t open sharing. Copied as Markdown instead.', tone: 'default' },
			],
			[
				'copyFailed',
				{ title: 'Couldn’t copy the card. Your browser didn’t allow it.', tone: 'error' },
			],
			[
				'shareFailed',
				{ title: 'Couldn’t share or copy the card. Try Copy as Markdown in More.', tone: 'error' },
			],
		] as const)('after %s', (outcome, toast) => {
			expect(shareToast(outcome, cardEn)).toEqual(toast)
		})
	})
})
