// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { $, write } from 'bun'
import { platform } from 'node:os'

import { definition } from './definition'
import { quickAction } from './quick-action'
import { render } from './render'

const plists = { 'add-to-stockpot.shortcut.plist': definition, ...quickAction }

await Promise.all(
	Object.entries(plists).map(async ([path, root]) => {
		const destination = `${import.meta.dir}/${path}`

		await write(destination, render(root))

		if (platform() === 'darwin') {
			await $`plutil -lint ${destination}`
		}
	}),
)
