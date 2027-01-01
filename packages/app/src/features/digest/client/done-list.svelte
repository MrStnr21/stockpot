<!--
	SPDX-License-Identifier: AGPL-3.0-or-later
	SPDX-FileCopyrightText: 2026 The stockpot authors
-->
<script lang="ts">
	import { Icon } from '@stockpot/ui/icon'

	import { t, type Locale } from '#/lib/i18n'

	import { doneLabel, type DoneRow } from './today-model'

	interface Props {
		items: readonly DoneRow[]
		locale: Locale
		offline: boolean
		isBusy: (noteId: number) => boolean
		onUndo: (noteId: number) => void
	}

	const { items, locale, offline, isBusy, onUndo }: Props = $props()

	const strings = $derived(t(locale).today)

	const icons = {
		understood: 'check',
		deeper: 'deeper',
		kept: 'bookmark',
		dismissed: 'trash',
	} as const
</script>

<section class="flex flex-col gap-2">
	<h2 class="px-1 font-ui text-kicker text-ink-3 uppercase">
		{strings.doneTitle.replace('{count}', String(items.length))}
	</h2>
	<ul class="overflow-hidden rounded-lg border border-line bg-surface">
		{#each items as item (item.card.noteId)}
			{@const busy = isBusy(item.card.noteId)}
			<li
				aria-busy={busy || undefined}
				class="relative flex min-h-12 items-center gap-2.5 py-1 pr-1.5 pl-3.5 not-first:before:absolute not-first:before:inset-s-11 not-first:before:inset-e-0 not-first:before:top-0 not-first:before:border-t not-first:before:border-line has-[a:active]:bg-fill"
			>
				<Icon name={icons[item.action]} size={16} class="shrink-0 text-accent-ink" />
				<!-- A deleted note has no page. While an action is being saved, leaving could cancel it. -->
				{#if item.action === 'dismissed' || busy}
					<span class="min-w-0 flex-1 truncate font-ui text-body-compact font-semibold">
						{item.card.title}
					</span>
				{:else}
					<!-- The link's ::after covers the whole row; Undo sits above it. -->
					<a
						href={`/notes/${item.card.noteId}`}
						aria-label={`${strings.readCard}: ${item.card.title}`}
						class="min-w-0 flex-1 truncate font-ui text-body-compact font-semibold outline-none after:absolute after:inset-0 focus-visible:after:rounded-sm focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-focus"
					>
						{item.card.title}
					</a>
				{/if}
				<span class="text-end font-ui text-body-s text-ink-2">{doneLabel(item, locale)}</span>
				{#if item.actedBy === 'today'}
					<button
						type="button"
						aria-label={strings.undoNote.replace('{title}', () => item.card.title)}
						disabled={offline || busy}
						onclick={() => onUndo(item.card.noteId)}
						class="relative z-1 min-h-10 min-w-11 shrink-0 cursor-pointer rounded-md px-2.5 font-ui text-body-compact font-semibold text-accent-ink focus-visible:outline-2 focus-visible:outline-focus enabled:active:bg-fill disabled:cursor-not-allowed disabled:text-ink-disabled"
					>
						{strings.undo}
					</button>
				{/if}
			</li>
		{/each}
	</ul>
</section>
