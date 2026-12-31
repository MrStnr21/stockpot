<!--
	SPDX-License-Identifier: AGPL-3.0-or-later
	SPDX-FileCopyrightText: 2026 The stockpot authors
-->
<script lang="ts">
	import { Icon } from '@stockpot/ui/icon'

	import type { NoteStatus } from '../shared/types'
	import type { NotesController } from './notes-controller.svelte'
	import type { NotesListStrings } from './row-view'

	interface Props {
		controller: NotesController
		strings: NotesListStrings
		statusLabels: Readonly<Record<NoteStatus, string>>
		/** A filter was cleared and its button is gone: the focus needs a new place. */
		oncleared: () => void
	}

	const { controller, strings, statusLabels, oncleared }: Props = $props()

	const filters = $derived(controller.view.filters)

	const category = $derived(controller.categories.find(({ id }) => id === filters.categoryId))
</script>

{#snippet chip(name: string, clear: () => void)}
	<button
		type="button"
		aria-label={strings.removeFilter.replaceAll('{name}', name)}
		onclick={() => {
			clear()
			oncleared()
		}}
		class="group/chip flex min-h-11 max-w-full min-w-0 cursor-pointer items-center rounded-full outline-focus focus-visible:outline-2 lg:min-h-7"
	>
		<span
			class="flex h-7 min-w-0 items-center gap-1 rounded-full bg-accent-soft ps-2.5 pe-1.5 text-caption font-semibold text-accent-ink group-active/chip:bg-accent-soft-pressed"
		>
			<span class="truncate">{name}</span>
			<Icon name="x" size={16} class="size-3.5" />
		</span>
	</button>
{/snippet}

{#if filters.status !== null || category !== undefined}
	<div class="flex flex-wrap items-center gap-x-1.5 lg:gap-y-1.5">
		{#if filters.status !== null}
			{@render chip(statusLabels[filters.status], () => {
				controller.setStatus(null)
			})}
		{/if}
		{#if category !== undefined}
			{@render chip(category.name, () => {
				controller.setCategory(null)
			})}
		{/if}
		<button
			type="button"
			onclick={() => {
				controller.clearFilters()
				oncleared()
			}}
			class="h-11 cursor-pointer rounded-xs px-1.5 text-caption font-semibold text-ink-2 underline-offset-2 outline-focus hover:underline focus-visible:outline-2 lg:h-7"
		>
			{strings.clearFilters}
		</button>
	</div>
{/if}
