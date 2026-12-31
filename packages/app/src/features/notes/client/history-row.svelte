<!--
	SPDX-License-Identifier: AGPL-3.0-or-later
	SPDX-FileCopyrightText: 2026 The stockpot authors
-->
<script lang="ts">
	import { CategoryIcon } from '@stockpot/ui/category'
	import { Icon } from '@stockpot/ui/icon'
	import { Spinner } from '@stockpot/ui/spinner'

	import type { NoteRow, NoteStatus } from '../shared/types'
	import { longPress } from './long-press'
	import { rowState, type NotesListStrings, type RowView } from './row-view'

	interface Props {
		row: NoteRow
		view: RowView
		statusLabels: Readonly<Record<NoteStatus, string>>
		strings: NotesListStrings
		/** Select mode: a tap toggles the row instead of opening the note. */
		selecting: boolean
		selected: boolean
		/** Its card is the page's content. */
		current: boolean
		ontoggle: (id: number) => void
		onpress: (id: number) => void
		/** A click on the row's link outside select mode. */
		onopen: (event: MouseEvent, id: number) => void
	}

	const {
		row,
		view,
		statusLabels,
		strings,
		selecting,
		selected,
		current,
		ontoggle,
		onpress,
		onopen,
	}: Props = $props()

	const press = longPress(() => {
		onpress(row.id)
	})

	const state = $derived(rowState(row, statusLabels, strings))

	const rowClasses = [
		'group/row flex min-h-11 w-full cursor-pointer items-center gap-2.5 rounded-sm px-2.5 py-1.5 text-start outline-focus lg:min-h-9',
		'hover:bg-fill-strong/60 focus-visible:outline-2 focus-visible:-outline-offset-2 active:bg-fill-strong',
		'aria-checked:bg-accent-soft aria-[current=true]:bg-accent-soft',
	]
</script>

{#snippet body()}
	{#if selecting}
		<span
			aria-hidden="true"
			class="grid size-5 shrink-0 place-items-center rounded-full border-(length:--border-width-list-check) border-line-strong text-on-accent group-aria-checked/row:border-accent group-aria-checked/row:bg-accent"
		>
			{#if selected}
				<Icon name="check" size={16} class="size-3 [stroke-width:var(--stroke-width-list-check)]" />
			{/if}
		</span>
	{:else}
		<CategoryIcon color={view.look.color} icon={view.look.icon} />
	{/if}
	<span class="flex min-w-0 flex-1 flex-col">
		<span
			data-unread={row.status === 'ready' || undefined}
			class="truncate text-body-s data-unread:font-semibold"
		>
			{row.text}
		</span>
		{#if view.segments !== null}
			<span class="truncate text-caption font-normal text-ink-2">
				{#each view.segments as segment, index (index)}
					{#if segment.match}
						<mark class="rounded-xs bg-accent-soft px-px text-accent-ink">{segment.text}</mark>
					{:else}
						{segment.text}
					{/if}
				{/each}
			</span>
		{/if}
	</span>
	<span class="sr-only">{state}</span>
	<!-- "Read" is the quiet default, so it draws nothing. The shapes differ, not only the colors. -->
	<span aria-hidden="true" class="flex shrink-0 items-center gap-1 text-ink-3">
		{#if row.private}
			<Icon name="lock" size={16} class="size-3.5" />
		{/if}
		{#if row.status === 'ready'}
			<span class="mx-1 size-2 rounded-full bg-accent-ink"></span>
		{:else if row.status === 'researching'}
			<Spinner size="sm" />
		{:else if row.status === 'failed'}
			<Icon name="alert" size={16} class="text-danger-ink" />
		{:else if row.status === 'archived'}
			<Icon name="archive" size={16} />
		{:else if row.status !== 'read'}
			<Icon name="clock" size={16} />
		{/if}
	</span>
{/snippet}

{#if selecting}
	<button
		type="button"
		role="checkbox"
		aria-checked={selected}
		onclick={() => {
			ontoggle(row.id)
		}}
		class={rowClasses}
	>
		{@render body()}
	</button>
{:else}
	<a
		href={`/notes/${row.id}`}
		title={[row.text, view.subtitle, state].filter((part) => part !== null).join('\n')}
		aria-current={current ? 'true' : undefined}
		onclick={(event) => {
			onopen(event, row.id)
		}}
		{@attach press}
		class={rowClasses}
	>
		{@render body()}
	</a>
{/if}
