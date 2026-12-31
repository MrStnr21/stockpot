<!--
	SPDX-License-Identifier: AGPL-3.0-or-later
	SPDX-FileCopyrightText: 2026 The stockpot authors
-->
<script lang="ts">
	import { Icon, type IconName } from '@stockpot/ui/icon'
	import type { Snippet } from 'svelte'

	interface Props {
		href: string
		icon: IconName
		current: boolean
		/** Drawn after the name; `null` and 0 draw nothing. */
		count?: number | null
		children: Snippet
		trail?: Snippet
	}

	const { href, icon, current, count = null, children, trail }: Props = $props()
</script>

<a
	{href}
	aria-current={current ? 'page' : undefined}
	class="flex h-11 items-center gap-3 rounded-sm px-2.5 font-ui text-label font-medium text-ink outline-focus hover:bg-fill-strong/60 focus-visible:outline-2 focus-visible:-outline-offset-2 active:bg-fill-strong aria-[current=page]:bg-accent-soft aria-[current=page]:font-semibold aria-[current=page]:text-accent-ink lg:h-10"
>
	<Icon name={icon} class="size-5" />
	{@render children()}
	{#if trail !== undefined || (count !== null && count > 0)}
		<span class="ms-auto text-caption font-semibold">
			{@render trail?.()}
			{#if count !== null && count > 0}{count}{/if}
		</span>
	{/if}
</a>
