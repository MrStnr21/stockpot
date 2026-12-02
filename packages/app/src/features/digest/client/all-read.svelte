<!--
	SPDX-License-Identifier: AGPL-3.0-or-later
	SPDX-FileCopyrightText: 2026 The stockpot authors
-->
<script lang="ts">
	import { Button } from '@stockpot/ui/button'
	import { Icon } from '@stockpot/ui/icon'

	import { t, type Locale } from '#/lib/i18n'

	import type { TodayView } from '../shared/today'
	import { allReadSummary } from './today-model'

	interface Props {
		view: TodayView
		locale: Locale
		offline: boolean
		loading: boolean
		onMore: () => void
	}

	const { view, locale, offline, loading, onMore }: Props = $props()

	const strings = $derived(t(locale).today)

	const summary = $derived(allReadSummary(view, locale))
</script>

{#if summary !== null}
	<section class="flex flex-col items-center gap-2.5 rounded-lg bg-fill px-5 pt-7 pb-6 text-center">
		<span
			class="mb-0.5 grid size-14 place-items-center rounded-full bg-accent-soft text-accent-ink"
		>
			<Icon name="check" size={24} />
		</span>
		<h2 class="font-read text-subheading">{strings.allReadTitle}</h2>
		<p class="max-w-aside font-ui text-body-compact/5.5 text-ink-2">
			{summary.cards}{summary.deeper === null ? '' : ` ${summary.deeper}`}
		</p>
		{#if summary.tomorrow !== null}
			<p class="max-w-aside font-ui text-body-compact/5.5 text-ink-2">{summary.tomorrow}</p>
			<Button
				variant="tonal"
				size="sm"
				class="mt-1.5"
				disabled={offline}
				{loading}
				onclick={onMore}
			>
				{strings.readMore}
			</Button>
		{/if}
	</section>
{/if}
