<!--
	SPDX-License-Identifier: AGPL-3.0-or-later
	SPDX-FileCopyrightText: 2026 The stockpot authors
-->
<script lang="ts">
	import { Button } from '@stockpot/ui/button'
	import { CategoryIcon } from '@stockpot/ui/category'
	import { Chip } from '@stockpot/ui/chip'
	import { Icon } from '@stockpot/ui/icon'

	import type { NotesCategory, NoteStatus } from '../shared/types'
	import type { NotesController } from './notes-controller.svelte'
	import type { NotesListStrings } from './row-view'

	interface Props {
		controller: NotesController
		strings: NotesListStrings
		statusLabels: Readonly<Record<NoteStatus, string>>
		open: boolean
	}

	let { controller, strings, statusLabels, open = $bindable(false) }: Props = $props()

	const panelId = $props.id()

	let box = $state<HTMLElement>()

	let toggle = $state<HTMLButtonElement>()

	const filters = $derived(controller.view.filters)

	const active = $derived(Number(filters.status !== null) + Number(filters.categoryId !== null))

	/** Closes the panel; the focus returns to its button. */
	export function close(): void {
		open = false
		toggle?.focus()
	}

	function isOutside(target: EventTarget | null) {
		return target instanceof Node && box?.contains(target) === false
	}

	function countOf(category: NotesCategory | null) {
		return category === null
			? controller.facets.allCategories
			: (controller.facets.categories.get(category.id) ?? 0)
	}
</script>

<svelte:document
	onpointerdown={(event) => {
		if (isOutside(event.target)) {
			open = false
		}
	}}
/>

<div
	bind:this={box}
	class="contents"
	onfocusout={(event) => {
		if (isOutside(event.relatedTarget)) {
			open = false
		}
	}}
>
	<button
		bind:this={toggle}
		type="button"
		aria-label={active === 0
			? strings.filter
			: strings.filterActive.replaceAll('{count}', String(active))}
		aria-expanded={open}
		aria-controls={panelId}
		data-active={active > 0 || undefined}
		onclick={() => {
			open = !open
		}}
		class="relative grid size-11 shrink-0 cursor-pointer place-items-center rounded-md text-ink-2 outline-focus hover:bg-fill-strong/60 focus-visible:outline-2 focus-visible:-outline-offset-2 aria-expanded:bg-fill-strong data-active:bg-accent-soft data-active:text-accent-ink"
	>
		<Icon name="filter" class="size-5.5" />
		{#if active > 0}
			<span
				aria-hidden="true"
				class="absolute -top-1 -right-1 grid h-4.5 min-w-4.5 place-items-center rounded-full bg-accent px-1 text-count-badge text-on-accent"
			>
				{active}
			</span>
		{/if}
	</button>

	<div
		id={panelId}
		role="group"
		aria-label={strings.filter}
		hidden={!open}
		class="absolute inset-x-0 top-13 z-10 flex max-h-[calc(100dvh-(--spacing(36)))] flex-col gap-3 overflow-y-auto rounded-md border border-line bg-surface p-3 shadow-(--shadow-toast) [&[hidden]]:hidden"
	>
		<div class="flex flex-col gap-0.5">
			<p class="px-1 text-caption text-ink-3">{strings.statusTitle}</p>
			<div
				role="group"
				aria-label={strings.statusTitle}
				class="flex flex-wrap gap-x-1.5 lg:[&>button]:min-h-10 [&>button>span]:h-8 [&>button>span]:px-2.5 [&>button>span]:text-detail"
			>
				<Chip
					selected={filters.status === null}
					count={controller.facets.all}
					onclick={() => {
						controller.setStatus(null)
					}}
				>
					{strings.all}
				</Chip>
				{#each controller.facets.statuses as chip (chip.status)}
					<Chip
						selected={filters.status === chip.status}
						count={chip.count}
						onclick={() => {
							controller.setStatus(chip.status)
						}}
					>
						{statusLabels[chip.status]}
					</Chip>
				{/each}
			</div>
		</div>
		<div role="group" aria-label={strings.categoryTitle} class="flex flex-col gap-0.5">
			<p class="px-1 pb-0.5 text-caption text-ink-3">{strings.categoryTitle}</p>
			{#each [null, ...controller.categories] as category (category?.id ?? 'all')}
				{@const chosen = filters.categoryId === (category?.id ?? null)}
				<button
					type="button"
					aria-pressed={chosen}
					onclick={() => {
						controller.setCategory(category?.id ?? null)
					}}
					class="flex h-11 shrink-0 cursor-pointer items-center gap-2.5 rounded-xs px-2 text-start text-body-s outline-focus hover:bg-fill focus-visible:outline-2 focus-visible:-outline-offset-2 aria-pressed:bg-accent-soft aria-pressed:font-semibold aria-pressed:text-accent-ink lg:h-9"
				>
					{#if category === null}
						<Icon name="list" size={16} class="size-4.5" />
					{:else}
						<CategoryIcon color={category.color} icon={category.icon} />
					{/if}
					<span class="flex-1 truncate">{category?.name ?? strings.allCategories}</span>
					{#if chosen}
						<Icon name="check" size={16} />
					{/if}
					<span class="min-w-5 text-end text-caption text-ink-3">{countOf(category)}</span>
				</button>
			{/each}
			<a
				href="/settings/categories"
				class="flex min-h-11 items-center self-start rounded-xs px-2 text-label text-accent-ink outline-focus focus-visible:outline-2 focus-visible:-outline-offset-2 lg:min-h-9"
			>
				{strings.manageCategories}
			</a>
		</div>
		<div class="flex items-center justify-between border-t border-line pt-2">
			<Button
				variant="ghost"
				size="sm"
				disabled={active === 0}
				onclick={() => {
					controller.clearFilters()
				}}
			>
				{strings.clearFilters}
			</Button>
			<Button variant="outline" size="sm" onclick={close}>{strings.done}</Button>
		</div>
	</div>
</div>
