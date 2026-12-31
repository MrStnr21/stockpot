// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import type { Locator, Page } from '@playwright/test'

const name = 'Navigation and notes'

/** The sidebar while it is part of the page: from 1024 px, and on /notes at any width. */
export function sidebar(page: Page): Locator {
	return page.getByRole('complementary', { name })
}

/** The sidebar opened as a drawer over the page, below 1024 px. */
export function drawer(page: Page): Locator {
	return page.getByRole('dialog', { name })
}
