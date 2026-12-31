// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

/*
 * The settings dialog fetches a settings page for its frame alone. A request with this header gets the
 * page without the sidebar and the capture sheet, which the page behind the dialog already has.
 */
export const partHeader = 'x-stockpot-part'

export const settingsPart = 'settings'
