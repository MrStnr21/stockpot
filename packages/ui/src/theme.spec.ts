// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { file } from 'bun'
import { describe, expect, it } from 'bun:test'

const theme = await file(`${import.meta.dirname}/theme.css`).text()

const kit = await file(`${import.meta.dirname}/../../../docs/design-canvas/kit.css`).text()

/** The colours in the block that `selector` opens, such as `{ ink: '0.21 0.016 240' }`. */
function colors(css: string, selector: string) {
	const body = css.split(`${selector} {`)[1]?.split('}')[0] ?? ''

	return Object.fromEntries(
		[...body.matchAll(/--color-(?<name>[\w-]+): oklch\((?<value>[^)]+)\);/gu)].map((match) => [
			match.groups?.name ?? '',
			match.groups?.value ?? '',
		]),
	)
}

const schemes = {
	light: colors(theme, "[data-scheme='light']"),
	dark: colors(theme, "[data-scheme='dark']"),
}

/** A linear sRGB channel as WCAG 2 weighs it, rounded to 8 bits as a screen shows it. */
function channel(linear: number) {
	const clipped = Math.min(1, Math.max(0, linear))
	const encoded = clipped <= 0.0031308 ? 12.92 * clipped : 1.055 * clipped ** (1 / 2.4) - 0.055
	const shown = Math.round(encoded * 255) / 255

	return shown <= 0.04045 ? shown / 12.92 : ((shown + 0.055) / 1.055) ** 2.4
}

/** WCAG 2 relative luminance of an OKLCH colour. */
function luminance(value: string) {
	const [lightness = Number.NaN, chroma = Number.NaN, hue = Number.NaN] = value
		.split(' ')
		.map(Number)

	const a = chroma * Math.cos((hue * Math.PI) / 180)
	const b = chroma * Math.sin((hue * Math.PI) / 180)
	const l = (lightness + 0.3963378 * a + 0.2158038 * b) ** 3
	const m = (lightness - 0.1055613 * a - 0.0638542 * b) ** 3
	const s = (lightness - 0.0894842 * a - 1.2914855 * b) ** 3

	return (
		0.2126 * channel(4.0767417 * l - 3.3077116 * m + 0.2309699 * s) +
		0.7152 * channel(-1.268438 * l + 2.6097574 * m - 0.3413194 * s) +
		0.0722 * channel(-0.0041961 * l - 0.7034186 * m + 1.7076147 * s)
	)
}

function contrast(foreground: string, background: string) {
	const [x, y] = [luminance(foreground), luminance(background)]

	return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)
}

const categories = ['english', 'ai', 'tech', 'concept', 'idea', 'other']

const grounds = ['canvas', 'surface', 'sidebar', 'fill', 'accent-soft']

/** Foregrounds, the grounds they are drawn on, and the ratio WCAG AA asks for. */
const pairs: [foregrounds: string[], grounds: string[], minimum: number][] = [
	[['ink', 'ink-2', 'ink-3', 'accent-ink'], grounds, 4.5],
	[['danger-ink'], ['canvas', 'surface', 'sidebar', 'fill', 'danger-soft'], 4.5],
	[['accent-ink'], ['accent-soft-pressed'], 4.5],
	[['on-accent'], ['accent', 'accent-pressed'], 4.5],
	[['on-danger'], ['danger'], 4.5],
	[['on-inverse', 'inverse-accent'], ['inverse'], 4.5],
	...categories.map((name): [string[], string[], number] => [
		[`cat-${name}-ink`],
		[`cat-${name}-soft`],
		4.5,
	]),
	[['focus', 'accent', 'danger', ...categories.map((name) => `cat-${name}`)], grounds, 3],
	[['line-strong'], ['canvas', 'surface', 'sidebar'], 3],
]

describe('theme colours', () => {
	it.each(['light', 'dark'] as const)('meet WCAG AA contrast in the %s scheme', (scheme) => {
		const failures = pairs.flatMap(([foregrounds, backgrounds, minimum]) =>
			foregrounds.flatMap((foreground) =>
				backgrounds
					.map((background) => ({
						pair: `${foreground} on ${background}`,
						ratio: contrast(schemes[scheme][foreground] ?? '', schemes[scheme][background] ?? ''),
					}))
					.filter(({ ratio }) => !(ratio >= minimum)),
			),
		)

		expect(failures).toEqual([])
	})

	it('use the same values for a forced scheme as for the system one', () => {
		expect(colors(theme, '@theme static')).toMatchObject(schemes.light)
		expect(colors(theme, ":root:not([data-scheme='light'])")).toEqual(schemes.dark)
	})

	it('match the design canvas kit', () => {
		expect(colors(kit, "[data-scheme='light']")).toEqual(schemes.light)
		expect(colors(kit, "[data-scheme='dark']")).toEqual(schemes.dark)
	})
})
