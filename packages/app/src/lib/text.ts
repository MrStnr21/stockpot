// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

/** Keep the UTF-16 limits of the note fields without cutting a surrogate pair in half. */
export function cutText(text: string, max: number): string {
	return text.slice(0, max).replace(/[\uD800-\uDBFF]$/u, '')
}
