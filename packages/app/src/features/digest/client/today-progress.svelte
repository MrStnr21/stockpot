<!--
	SPDX-License-Identifier: AGPL-3.0-or-later
	SPDX-FileCopyrightText: 2026 The stockpot authors
-->
<script lang="ts">
	import type { Locale } from '#/lib/i18n'

	import { labels, type TodayProgress } from './today-model'

	interface Props {
		progress: TodayProgress
		locale: Locale
		aside?: boolean
	}

	const { progress, locale, aside = false }: Props = $props()

	const text = $derived(labels(progress, locale))
</script>

<div class="group/progress flex flex-col gap-2" data-aside={aside || undefined}>
	{#if aside}
		<p aria-hidden="true" class="font-read text-read-display">{text.count}</p>
	{/if}
	<div
		role="progressbar"
		aria-label={text.read}
		aria-valuenow={progress.read}
		aria-valuemax={progress.total}
		class="h-1.5 overflow-hidden rounded-full bg-fill-strong"
	>
		<span
			class="block h-full w-(--progress) rounded-full bg-accent"
			style:--progress={`${progress.fraction * 100}%`}
		></span>
	</div>
	<p
		aria-live="polite"
		class="flex justify-between gap-2 font-ui text-caption tracking-normal text-ink-2 group-data-aside/progress:text-body-s"
	>
		<span class:sr-only={aside}>{text.read}</span>
		<span>{text.time}</span>
	</p>
</div>
