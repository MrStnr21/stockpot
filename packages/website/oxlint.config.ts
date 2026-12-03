// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { defineConfig } from 'oxlint'

import { componentConfig, specOverride } from '../../tools/lint/base.ts'

export default defineConfig({
	...componentConfig,
	overrides: [
		...componentConfig.overrides,
		specOverride(['**/*.spec.ts']),
		{
			files: ['scripts/check-dist.ts'],
			globals: { HTMLRewriter: 'readonly', process: 'readonly' },
		},
	],
	rules: {
		...componentConfig.rules,
		'eslint/no-restricted-imports': [
			'error',
			{
				patterns: [
					{
						group: ['@stockpot/app', '@stockpot/app/**', '**/app/src/**'],
						message: 'The documentation site never imports the app.',
					},
				],
			},
		],
	},
})
