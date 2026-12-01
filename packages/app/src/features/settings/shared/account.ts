// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import type { OnboardingMessages } from '#/lib/i18n/onboarding-en'

/** The setup form's first Valibot issue, as `{ field: v.getDotPath(issue), type: issue.type }`. */
export interface AccountIssue {
	readonly field: string | null
	readonly type: string
}

/** Which field an error sits under and its line in the `onboarding.account.errors` strings. */
export interface AccountError {
	readonly field: 'code' | 'password' | 'confirmation'
	readonly key: keyof OnboardingMessages['account']['errors']
}

/*
 * A code longer than any setup code cannot be the right one, so it reads as a wrong code. An issue
 * without a known field (a form that is not an object) is shown under the password, the field most
 * forms fail on.
 */
export function accountErrorKey(issue: AccountIssue | null): AccountError | null {
	if (issue === null) {
		return null
	}

	if (issue.field === 'code') {
		return { field: 'code', key: issue.type === 'max_length' ? 'wrongCode' : 'codeMissing' }
	}

	if (issue.field === 'confirmation') {
		return { field: 'confirmation', key: 'mismatch' }
	}

	const isTooLong = issue.field === 'password' && issue.type === 'max_length'

	return { field: 'password', key: isTooLong ? 'passwordLong' : 'passwordShort' }
}
