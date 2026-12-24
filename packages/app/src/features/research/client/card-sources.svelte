<!--
	SPDX-License-Identifier: AGPL-3.0-or-later
	SPDX-FileCopyrightText: 2026 The stockpot authors
-->
<script lang="ts">
	import { Icon } from '@stockpot/ui/icon'

	import type { CardMessages } from '#/lib/i18n/card-en'

	import type { SourceLink } from './card-screen'

	interface Props {
		sources: readonly SourceLink[]
		/** Says "None" when a card has no sources; a word's card leaves the section out. */
		showsNone: boolean
		strings: CardMessages
	}

	const { sources, showsNone, strings }: Props = $props()

	const headingClass = 'font-ui text-detail font-semibold text-ink-2'
</script>

{#if sources.length > 0}
	<section class="flex flex-col gap-2.5">
		<h4 class={headingClass}>{strings.sources}</h4>
		{#each sources as source (source.url)}
			<a
				href={source.url}
				target="_blank"
				rel="noopener noreferrer"
				referrerpolicy="no-referrer"
				class="flex gap-2 rounded-xs text-accent-ink outline-focus focus-visible:outline-2 focus-visible:outline-offset-2"
			>
				<Icon name="link" size={16} class="mt-0.5" />
				<span class="flex min-w-0 flex-col">
					<span class="font-ui text-label wrap-anywhere">{source.title}</span>
					{#if source.supports !== undefined}
						<span class="font-ui text-caption wrap-anywhere text-ink-2">{source.supports}</span>
					{/if}
					<span class="truncate font-ui text-caption text-ink-3">{source.host}</span>
					<span class="sr-only">{strings.opensNewTab}</span>
				</span>
			</a>
		{/each}
	</section>
{:else if showsNone}
	<section class="flex flex-col gap-1.5">
		<h4 class={headingClass}>{strings.sources}</h4>
		<p class="font-ui text-body-s text-ink-3">{strings.sourcesNone}</p>
	</section>
{/if}
