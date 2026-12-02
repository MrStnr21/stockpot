<!--
	SPDX-License-Identifier: AGPL-3.0-or-later
	SPDX-FileCopyrightText: 2026 The stockpot authors
-->
<script lang="ts">
	import { Button } from '@stockpot/ui/button'
	import { Icon } from '@stockpot/ui/icon'

	import type { Messages } from '#/lib/i18n/en'

	import type { TodayView } from '../shared/today'

	interface Props {
		tomorrow: TodayView['tomorrow']
		limit: number
		strings: Messages['today']
		offline: boolean
		loading: boolean
		onMore: () => void
		aside?: boolean
	}

	const { tomorrow, limit, strings, offline, loading, onMore, aside = false }: Props = $props()
</script>

<section
	data-aside={aside || undefined}
	class="group/tomorrow flex flex-col gap-2.5 rounded-lg bg-fill p-4"
>
	<h2 class="flex items-center gap-2 font-ui text-body-compact font-semibold">
		<Icon name="clock" size={18} class="shrink-0 text-ink-2" />
		{strings.tomorrowTitle.replace('{count}', String(tomorrow.count))}
	</h2>
	{#if tomorrow.terms.length > 0}
		<ul class="flex flex-wrap gap-1.5">
			{#each tomorrow.terms as term, index (`${index}:${term}`)}
				<li
					class="rounded-full bg-surface px-2.5 py-1 font-ui text-body-s font-medium wrap-anywhere"
				>
					{term}
				</li>
			{/each}
		</ul>
	{/if}
	<p class="font-ui text-body-s text-ink-2 group-data-aside/tomorrow:hidden">
		{strings.tomorrowRule.replace('{limit}', String(limit))}
	</p>
	<Button
		variant="tonal"
		size="sm"
		class="self-start"
		disabled={offline}
		{loading}
		onclick={onMore}
	>
		{strings.readMore}
	</Button>
</section>
