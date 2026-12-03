// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { renderLlms } from '../llms'
import { loadDocumentation } from '../load-pages'

export async function GET(): Promise<Response> {
	return new Response(renderLlms(await loadDocumentation()), {
		headers: { 'Content-Type': 'text/plain; charset=utf-8' },
	})
}
