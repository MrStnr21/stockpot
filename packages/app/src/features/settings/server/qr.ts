// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { renderSVG } from 'uqr'

/*
 * A QR code of `text` as an SVG string, black on white in both schemes, because a camera needs that
 * contrast. The page passes only the configured public origin, never anything a request carries.
 */
export function qrSvg(text: string): string {
	return renderSVG(text, { whiteColor: 'white', blackColor: 'black' })
}
