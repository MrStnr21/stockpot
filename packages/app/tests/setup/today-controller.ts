// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { faker } from '@faker-js/faker'
import { Factory } from 'fishery'

import type { TodayApi, TodayResult } from '#/features/digest/client/today-api'
import type { TodayItem, TodayView } from '#/features/digest/shared/today'

export const todayItemFactory = Factory.define<TodayItem>(({ sequence }) => ({
	position: sequence,
	card: {
		noteId: sequence,
		title: faker.word.noun(),
		isPrivate: false,
		category: null,
		flag: null,
		minutes: 2,
		sense: null,
		block: null,
		canGoDeeper: false,
		reason: null,
	},
	action: null,
	actedBy: null,
	deeperLevel: null,
	isDeleted: false,
}))

export function todayView(items: TodayView['items']): TodayView {
	return {
		digest: { id: 42, day: '2026-11-19', isOpened: false },
		items,
		tomorrow: { count: 0, terms: [] },
		timeZone: 'UTC',
		digestTime: '08:30',
		limit: 7,
	}
}

async function fail(): Promise<TodayResult<never>> {
	return { kind: 'failed' }
}

export function todayApi(methods: Partial<TodayApi> = {}): TodayApi {
	return { today: fail, act: fail, undo: fail, opened: fail, more: fail, ...methods }
}

interface TestBrowser {
	readonly document: EventTarget & {
		visibilityState: DocumentVisibilityState
		readonly documentElement: { readonly dataset: DOMStringMap }
	}
	readonly window: EventTarget
	readonly navigator: { onLine: boolean }
	readonly setVisibility: (state: DocumentVisibilityState) => void
}

export function todayBrowser(visibilityState: DocumentVisibilityState = 'visible'): TestBrowser {
	const document = Object.assign(new EventTarget(), {
		visibilityState,
		documentElement: { dataset: {} },
	})

	const window = new EventTarget()
	const navigator = { onLine: true }

	function setVisibility(state: DocumentVisibilityState) {
		document.visibilityState = state
		document.dispatchEvent(new Event('visibilitychange'))
	}

	return { document, window, navigator, setVisibility }
}
