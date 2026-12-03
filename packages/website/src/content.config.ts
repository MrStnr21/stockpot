// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { defineCollection } from 'astro:content'
import { glob } from 'astro/loaders'

import { pages, slugOf } from './site'

const docs = defineCollection({
	loader: glob({
		base: '../../docs',
		pattern: pages.map(({ path }) => path.slice('docs/'.length)),
		generateId: ({ entry }) => slugOf(`docs/${entry}`),
	}),
})

export const collections = { docs }
