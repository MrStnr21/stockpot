// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { $, write } from 'bun'
import { platform } from 'node:os'

import { definition } from './definition'
import { render } from './render'

const destination = `${import.meta.dir}/add-to-stockpot.shortcut.plist`

await write(destination, render(definition))

if (platform() === 'darwin') {
	await $`plutil -lint ${destination}`
}
