// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { describe, expect, it } from 'bun:test'
import { faker } from '@faker-js/faker'

import { qrSvg } from './qr'

describe('qrSvg', () => {
	it('draws an SVG', () => {
		expect(qrSvg(faker.internet.url())).toStartWith('<svg')
	})

	it('draws the same code for the same text', () => {
		const origin = faker.internet.url()

		expect(qrSvg(origin)).toBe(qrSvg(origin))
	})

	it('draws a different code for a different text', () => {
		const origin = faker.internet.url()

		expect(qrSvg(`${origin}/a`)).not.toBe(qrSvg(`${origin}/b`))
	})
})
