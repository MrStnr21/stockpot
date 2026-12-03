// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { satteri } from '@astrojs/markdown-satteri'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'astro/config'

import { documentationMarkup } from './src/documentation-markup'
import { BASE, SITE_ORIGIN } from './src/site'

export default defineConfig({
	site: SITE_ORIGIN,
	base: BASE,
	trailingSlash: 'always',
	build: { format: 'directory' },
	devToolbar: { enabled: false },
	markdown: {
		processor: satteri({
			hastPlugins: [documentationMarkup],
			features: { smartPunctuation: false },
		}),
		shikiConfig: { themes: { light: 'github-light', dark: 'github-dark' } },
	},
	vite: { plugins: [tailwindcss()] },
})
