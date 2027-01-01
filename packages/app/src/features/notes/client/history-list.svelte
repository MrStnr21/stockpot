<!--
	SPDX-License-Identifier: AGPL-3.0-or-later
	SPDX-FileCopyrightText: 2026 The stockpot authors
-->
<script lang="ts">
	import { Button } from '@stockpot/ui/button'
	import { Icon } from '@stockpot/ui/icon'
	import { tick } from 'svelte'

	import type { NoteRow, NoteStatus } from '../shared/types'
	import { holdPlace, nearEnd } from './dom'
	import HistoryRow from './history-row.svelte'
	import type { NotesController } from './notes-controller.svelte'
	import { counted } from './notes-toasts.svelte'
	import { rowView, type NotesListStrings } from './row-view'

	interface Props {
		controller: NotesController
		strings: NotesListStrings
		statusLabels: Readonly<Record<NoteStatus, string>>
		/** The note whose card the page shows. */
		current: number | null
		/** The level of the day headings, one below the list's own. */
		headingLevel: 2 | 3
		onopen: (event: MouseEvent, id: number) => void
	}

	const { controller, strings, statusLabels, current, headingLevel, onopen }: Props = $props()

	const byId = $derived(new Map(controller.categories.map((category) => [category.id, category])))

	const view = $derived(controller.view)

	const isSelecting = $derived(controller.selection.isActive)

	const shownRows = $derived(view.rows)

	let list = $state<HTMLElement>()

	// Runs before the new rows are drawn, while the old ones still show the place to keep.
	$effect.pre(() => {
		if (list !== undefined && shownRows.length > 0) {
			tick()
				.then(holdPlace(list))
				.catch(() => null)
		}
	})

	const loadMore = nearEnd(() => {
		controller.loadMore()
	})
</script>

{#snippet rows(list: readonly NoteRow[])}
	<ul class="flex flex-col gap-px">
		{#each list as row (row.id)}
			<li data-note={row.id}>
				<HistoryRow
					{row}
					view={rowView(row, byId, strings)}
					{statusLabels}
					{strings}
					selecting={isSelecting}
					selected={controller.selected.has(row.id)}
					current={current === row.id}
					{onopen}
					ontoggle={(id) => {
						controller.toggle(id)
					}}
					onpress={(id) => {
						controller.press(id)
					}}
				/>
			</li>
		{/each}
	</ul>
{/snippet}

{#snippet empty(icon: 'search' | 'list' | 'pot', title: string, text: string)}
	<div class="flex flex-col items-center gap-2 px-4 pt-8 pb-3 text-center">
		<Icon name={icon} class="size-6 text-ink-3" />
		<p class="text-body-s font-semibold wrap-anywhere">{title}</p>
		<p class="text-detail text-ink-2">{text}</p>
	</div>
{/snippet}

<div
	bind:this={list}
	data-history
	aria-busy={view.isLoading || undefined}
	class="flex min-h-0 flex-1 [scrollbar-width:thin] flex-col overflow-y-auto overscroll-contain px-3 pb-4 [overflow-anchor:none] short:flex-none short:overflow-visible"
>
	{#if controller.groups === null}
		{#if view.total !== null && view.rows.length > 0}
			<p class="px-2.5 pt-2.5 pb-1 text-caption text-ink-2">
				{counted(strings.resultsOne, strings.resultsOther, view.total)}
			</p>
		{/if}
		{@render rows(view.rows)}
	{:else}
		{#each controller.groups as group (group.key)}
			<section>
				<svelte:element
					this={`h${headingLevel}`}
					class="sticky top-0 z-1 bg-sidebar px-2.5 pt-2.5 pb-1 text-micro text-ink-3"
				>
					{group.label}
				</svelte:element>
				{@render rows(group.rows)}
			</section>
		{/each}
	{/if}

	{#if controller.empty === 'search'}
		{@render empty(
			'search',
			strings.noResultsTitle.replaceAll('{query}', view.filters.q),
			strings.noResults,
		)}
		<Button
			variant="outline"
			size="sm"
			class="self-center"
			onclick={() => {
				controller.clearSearch()
			}}
		>
			{strings.clearSearch}
		</Button>
	{:else if controller.empty === 'filters'}
		{@render empty('list', strings.noMatchesTitle, strings.noMatches)}
		<Button
			variant="outline"
			size="sm"
			class="self-center"
			onclick={() => {
				controller.clearFilters()
			}}
		>
			{strings.clearFilters}
		</Button>
	{:else if controller.empty === 'instance'}
		{@render empty('pot', strings.emptyTitle, strings.empty)}
		<Button href="/add" size="sm" class="self-center">{strings.addNote}</Button>
	{/if}

	{#if view.nextCursor !== null}
		{#key view.rows.length}
			<div aria-hidden="true" class="h-px shrink-0" {@attach loadMore}></div>
		{/key}
		<Button
			variant="ghost"
			size="sm"
			class="self-center"
			loading={view.isLoadingMore}
			onclick={() => {
				controller.loadMore()
			}}
		>
			{strings.showMore}
		</Button>
	{/if}
</div>
