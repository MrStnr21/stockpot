// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import type { BlocksPanel } from './card-panel'
import { clockTime, fill, type TextContext } from './card-text'

export interface BannerTexts {
	readonly title: string
	readonly text: string
}

/** The banner over a draft or an unsure card. */
export function bannerTexts(panel: BlocksPanel, context: TextContext): BannerTexts | null {
	const { strings } = context
	const { card, banner, redoFailure } = panel

	if (banner === 'draft') {
		if (redoFailure?.kind === 'auth') {
			const text =
				redoFailure.engine === 'agent-command' ? strings.draftSignInText : strings.draftKeyText

			return { title: strings.draftTitle, text }
		}

		if (redoFailure?.cause === 'no_category') {
			return { title: strings.draftTitle, text: strings.draftNoCategoryText }
		}

		let text = strings.draftText

		if (card.redoAt !== null) {
			text =
				Date.parse(card.redoAt) > Date.now()
					? fill(strings.draftRedoText, { time: clockTime(card.redoAt, context) })
					: strings.draftRewritingText
		}

		return { title: strings.draftTitle, text }
	}

	if (banner === 'unsure') {
		const noSources = card.sources.length === 0
		const alone = noSources ? strings.unsureNoSourcesText : strings.unsureText
		const deeper = noSources ? strings.unsureNoSourcesDeeperText : strings.unsureDeeperText
		const text = panel.canGoDeeper ? deeper : alone

		return { title: strings.unsureTitle, text }
	}

	return null
}
