<!--
	SPDX-License-Identifier: AGPL-3.0-or-later
	SPDX-FileCopyrightText: 2026 The stockpot authors
-->
<script lang="ts">
	import { IconButton } from '@stockpot/ui/button'
	import { Icon } from '@stockpot/ui/icon'
	import { SearchField } from '@stockpot/ui/search-field'
	import { onDestroy, onMount, tick } from 'svelte'

	import { isPlainClick } from '#/lib/clicks'
	import { listenToOthers, NotesAnnouncer, visit } from '#/lib/events'
	import type { Messages } from '#/lib/i18n/en'
	import type { NavKey } from '#/lib/nav'

	import { filtersSearch, maxQueryLength, type NoteFilters } from '../shared/filters'
	import type { CountRow, NotesCategory, NotesPage } from '../shared/types'
	import ActiveFilters from './active-filters.svelte'
	import CategoryPicker from './category-picker.svelte'
	import { CurrentNote } from './current-note.svelte'
	import { endsSelection, limitInput } from './dom'
	import { Drawer } from './drawer.svelte'
	import HistoryList from './history-list.svelte'
	import { NotesController } from './notes-controller.svelte'
	import NotesFilter from './notes-filter.svelte'
	import NotesToast from './notes-toast.svelte'
	import { counted } from './notes-toasts.svelte'
	import { replaceFiltersUrl, replaceNoteUrl, rowHref } from './open-note'
	import { refreshOnReturn, type ReturnRefresh } from './return-refresh'
	import { statusLabels, type NotesListStrings } from './row-view'
	import SelectionBar from './selection-bar.svelte'
	import SidebarLink from './sidebar-link.svelte'

	interface Props {
		/** The first page as the server rendered it. */
		initial: NotesPage
		counts: readonly CountRow[]
		categories: readonly NotesCategory[]
		filters: NoteFilters
		timeZone: string
		locale: string
		renderedAt: number
		strings: NotesListStrings
		nav: Messages['nav']
		newNote: string
		/** The destination to mark as the current page. */
		page: NavKey | null
		/** The note whose card the page shows. */
		note: number | null
		/** The page has a card pane, which follows the rows without a page load from 48rem up. */
		hasPane: boolean
		/** The cards still open in Today; `null` or 0 draws nothing. */
		todayCount: number | null
	}

	const {
		initial,
		counts,
		categories,
		filters,
		timeZone,
		locale,
		renderedAt,
		strings,
		nav,
		newNote,
		page,
		note,
		hasPane,
		todayCount,
	}: Props = $props()

	// The list already shows its own bulk changes: it never reloads on its own announcement.
	const announcer = new NotesAnnouncer()

	// The island's props are its starting state; the controller owns every change after that.
	const controller = new NotesController({
		initial,
		counts,
		categories,
		filters,
		timeZone,
		locale,
		renderedAt,
		strings,
		fetch: async (url, init) => fetch(url, init),
		notesChanged: announcer.announce,
	})

	function isWide() {
		return matchMedia('(min-width: 48rem)').matches
	}

	const currentNote = new CurrentNote({ initial: note, isWide: () => hasPane && isWide() })

	/** Where a link in the open drawer leads, until the drawer has closed. */
	let next: string | null = null

	const drawer = new Drawer({
		onClosed: () => {
			const href = next

			next = null

			// The focus comes back here from the settings dialog too, once that closes.
			focusMenuButton()
				.then(() => {
					if (href !== null) {
						visit(href)
					}
				})
				.catch(() => null)
		},
	})

	let returns: ReturnRefresh | null = null

	const labels = statusLabels(strings)

	let path = ''

	let topBar = $state<HTMLElement>()

	let sidebar = $state<HTMLElement>()

	let filter = $state<NotesFilter>()

	let isFilterOpen = $state(false)

	let isPickerOpen = $state(false)

	const isSelecting = $derived(controller.selection.isActive)

	const isBlank = $derived(controller.empty === 'instance')

	/** On /notes the list is the page itself: on a phone always, up to 64rem until a note is open. */
	const asPage = $derived.by(() => {
		if (!hasPane) {
			return null
		}

		return currentNote.current === null ? 'narrow' : 'phone'
	})

	async function focusMenuButton() {
		await tick()
		topBar?.querySelector('button')?.focus()
	}

	async function focusCloseButton() {
		await tick()
		sidebar?.querySelector<HTMLElement>('[data-close]')?.focus()
	}

	/**
	 * Puts the filters and the open note into the current history entry. The entries of this page differ
	 * only in the drawer, so each of them shows what the page shows now.
	 */
	function writeUrl() {
		// Settings opened over this page have addresses of their own.
		if (location.pathname !== path) {
			return
		}

		replaceFiltersUrl(filtersSearch(controller.view.filters))

		if (hasPane) {
			replaceNoteUrl(currentNote.current)
		}
	}

	/** Leaves for another page. An open drawer closes first, so back returns to the page as it was left. */
	function leave(href: string) {
		if (drawer.isOpen) {
			next = href
			drawer.close()
		} else {
			visit(href)
		}
	}

	/** After a note opened from the list as the page: the list made room for the card, so the focus moves. */
	function leaveList(wasPage: boolean) {
		if (wasPage && asPage !== 'narrow' && matchMedia('(width < 64rem)').matches) {
			focusMenuButton().catch(() => null)
		}
	}

	function openRow(event: MouseEvent, id: number) {
		if (!isPlainClick(event)) {
			return
		}

		if (!hasPane || !isWide()) {
			event.preventDefault()
			leave(rowHref(id, filtersSearch(controller.view.filters), isWide()))

			return
		}

		const wasPage = asPage === 'narrow'

		currentNote.click(event, id)

		drawer.close()
		leaveList(wasPage)
	}

	/* A link in an open drawer. `/add` stays with the capture sheet, which opens over the drawer. */
	function followLink(event: MouseEvent) {
		const link = event.target instanceof Element ? event.target.closest('a') : null

		if (
			drawer.isOpen &&
			link !== null &&
			!event.defaultPrevented &&
			isPlainClick(event) &&
			link.getAttribute('href') !== '/add'
		) {
			event.preventDefault()
			leave(link.href)
		}
	}

	/* Escape undoes one thing at a time: the filter panel, the search, select mode, then the drawer. */
	function handleKeydown(event: KeyboardEvent) {
		const isDialogOpen = document.querySelector('dialog[open]') !== null

		if (event.key !== 'Escape' || event.defaultPrevented || isDialogOpen) {
			return
		}

		const isSearching =
			event.target instanceof HTMLInputElement &&
			sidebar?.contains(event.target) === true &&
			controller.query !== ''

		if (isFilterOpen) {
			filter?.close()
		} else if (isSearching) {
			event.preventDefault()
			controller.clearSearch()
		} else if (endsSelection(event, isSelecting, isDialogOpen)) {
			controller.done()
		} else {
			drawer.close()
		}
	}

	$effect(() => {
		const main = document.querySelector('main')

		main?.toggleAttribute('inert', drawer.isOpen)

		if (drawer.isOpen) {
			focusCloseButton().catch(() => null)
			returns?.ask()
		}
	})

	onMount(() => {
		const pinned = matchMedia('(min-width: 64rem)')

		function resized() {
			drawer.resized()
		}

		returns = refreshOnReturn(
			{ document, window: globalThis },
			{
				refresh: async (signal) => controller.refresh(signal),
				reload: () => {
					controller.notesChanged()
				},
			},
		)

		path = location.pathname
		drawer.follow()
		sidebar
			?.querySelector('[data-history] [aria-current="true"]')
			?.scrollIntoView({ block: 'nearest' })
		pinned.addEventListener('change', resized)

		const stopListening = listenToOthers(announcer, () => {
			controller.notesChanged()
		})

		return () => {
			pinned.removeEventListener('change', resized)
			stopListening()
			returns?.stop()
		}
	})

	onDestroy(() => {
		controller.destroy()
	})
</script>

<svelte:document onkeydown={handleKeydown} />

<svelte:window
	onpopstate={() => {
		writeUrl()
		drawer.follow()
	}}
	onpageshow={(event) => {
		if (event.persisted) {
			drawer.follow()

			if (drawer.isOpen) {
				focusCloseButton().catch(() => null)
			}
		}
	}}
/>

<header
	bind:this={topBar}
	data-as-page={asPage}
	inert={drawer.isOpen}
	class="fixed inset-x-0 top-0 z-5 flex h-topbar items-end justify-between border-b border-line bg-canvas px-1.5 pb-1.5 data-[as-page=narrow]:hidden max-md:data-[as-page=phone]:hidden lg:hidden"
>
	<IconButton
		icon="menu"
		label={nav.openMenu}
		variant="plain"
		aria-expanded={drawer.isOpen}
		onclick={() => {
			drawer.open()
		}}
	/>
	<a
		href="/add"
		aria-label={newNote}
		class="grid size-11 place-items-center rounded-full text-ink-2 outline-focus focus-visible:outline-2 focus-visible:outline-offset-2 active:bg-fill-strong"
	>
		<Icon name="plus" class="size-5" />
	</a>
</header>

{#if drawer.isOpen}
	<div
		aria-hidden="true"
		data-drawer-scrim
		onclick={() => {
			drawer.close()
		}}
		class="fixed inset-0 z-8 bg-scrim lg:hidden"
	></div>
{/if}

<!-- Under the toasts, over the rest of the page. A drawer below 64rem, the page itself on /notes, and always on the page from 64rem up. -->
<!-- svelte-ignore a11y_no_noninteractive_element_interactions, a11y_click_events_have_key_events -->
<aside
	bind:this={sidebar}
	aria-label={nav.sidebar}
	role={drawer.isOpen ? 'dialog' : undefined}
	aria-modal={drawer.isOpen || undefined}
	data-open={drawer.isOpen || undefined}
	data-as-page={asPage}
	onclick={followLink}
	onkeydown={(event) => {
		const wasPage = asPage === 'narrow'

		currentNote.keydown(event, controller.view.rows, isSelecting)
		leaveList(wasPage)
	}}
	class={[
		'fixed inset-y-0 left-0 z-9 flex w-sidebar max-w-full flex-col border-e border-line bg-sidebar font-ui text-ink',
		'transition-[translate,visibility] duration-(--duration-base) ease-enter motion-reduce:transition-none',
		// Too low for a list of its own, as a phone on its side: the sidebar scrolls as a whole.
		'short:overflow-y-auto short:[overflow-anchor:none]',
		// An open drawer is visible from the first frame of its slide, so its close button takes the focus.
		'max-lg:invisible max-lg:w-drawer max-lg:-translate-x-full max-lg:data-open:visible max-lg:data-open:translate-x-0 max-lg:data-open:shadow-(--shadow-toast) max-lg:data-open:transition-[translate]',
		'max-md:data-[as-page=phone]:visible max-md:data-[as-page=phone]:w-full max-md:data-[as-page=phone]:translate-x-0 max-md:data-[as-page=phone]:border-e-0',
		'max-lg:data-[as-page=narrow]:visible max-lg:data-[as-page=narrow]:w-full max-lg:data-[as-page=narrow]:translate-x-0 max-lg:data-[as-page=narrow]:border-e-0',
	]}
>
	<div
		class="flex flex-col gap-2 px-3 pt-[max(env(safe-area-inset-top),--spacing(3.5))] pb-2 lg:pt-3.5"
	>
		<div class="flex h-9 items-center justify-between ps-1.5">
			<a
				href="/"
				class="flex items-center gap-2 rounded-xs font-read text-title-s font-semibold outline-focus focus-visible:outline-2 focus-visible:outline-offset-2"
			>
				<img src="/icons/favicon.svg" alt="" class="size-7" />
				stockpot
			</a>
			{#if drawer.isOpen}
				<IconButton
					icon="x"
					label={strings.close}
					variant="plain"
					data-close
					class="-me-1"
					onclick={() => {
						drawer.close()
					}}
				/>
			{/if}
		</div>

		<div class="relative flex items-center gap-1.5">
			<div class="min-w-0 flex-1 lg:[&_input]:text-body-s" {@attach limitInput(maxQueryLength)}>
				<SearchField
					label={strings.searchLabel}
					placeholder={strings.searchPlaceholder}
					clearLabel={strings.clearSearch}
					bind:value={
						() => controller.query,
						(text) => {
							controller.typeQuery(text)
						}
					}
					loading={controller.view.isLoading}
					disabled={isBlank}
				/>
			</div>
			{#if !isBlank}
				<NotesFilter
					bind:this={filter}
					{controller}
					{strings}
					statusLabels={labels}
					bind:open={isFilterOpen}
				/>
			{/if}
		</div>

		<ActiveFilters
			{controller}
			{strings}
			statusLabels={labels}
			oncleared={() => {
				filter?.close()
			}}
		/>

		<nav aria-label={nav.label} class="flex flex-col gap-0.5 pt-1">
			<SidebarLink href="/add" icon="plus" current={page === 'add'}>
				{newNote}
				{#snippet trail()}
					<kbd
						aria-hidden="true"
						class="hidden rounded-xs bg-fill-strong px-1.5 font-ui text-caption text-ink-2 lg:pointer-fine:inline"
					>
						N
					</kbd>
				{/snippet}
			</SidebarLink>
			<SidebarLink href="/" icon="sun" current={page === 'today'} count={todayCount}>
				{nav.today}
			</SidebarLink>
			<SidebarLink href="/base" icon="bookmark" current={page === 'base'}>
				{nav.base}
			</SidebarLink>
		</nav>
	</div>

	<div
		class="flex min-h-9 shrink-0 items-center justify-between border-t border-line ps-5.5 pe-3 pt-1"
	>
		<svelte:element this={hasPane ? 'h1' : 'h2'} class="text-caption font-semibold text-ink-2">
			{isSelecting
				? counted(strings.selectedOne, strings.selectedOther, controller.selection.ids.length)
				: strings.heading}
		</svelte:element>
		{#if !isBlank}
			<button
				type="button"
				onclick={() => {
					if (isSelecting) {
						controller.done()
					} else {
						controller.startSelecting()
					}
				}}
				class="h-11 cursor-pointer rounded-xs px-2 text-caption font-semibold text-accent-ink outline-focus hover:bg-fill-strong/60 focus-visible:outline-2 focus-visible:-outline-offset-2 lg:h-8"
			>
				{isSelecting ? strings.done : strings.select}
			</button>
		{/if}
	</div>

	<HistoryList
		{controller}
		{strings}
		statusLabels={labels}
		current={currentNote.current}
		headingLevel={hasPane ? 2 : 3}
		onopen={openRow}
	/>

	{#if isSelecting}
		<SelectionBar
			{controller}
			{strings}
			onmove={() => {
				isPickerOpen = true
			}}
		/>
	{:else}
		<div
			class="border-t border-line bg-sidebar p-2 pb-[calc(--spacing(2)+env(safe-area-inset-bottom))] short:sticky short:bottom-0 short:z-2"
		>
			<SidebarLink href="/settings" icon="sliders" current={page === 'settings'}>
				{nav.settings}
			</SidebarLink>
		</div>
	{/if}
</aside>

<CategoryPicker {controller} {strings} bind:open={isPickerOpen} />
<NotesToast toast={controller.toasts.current} />
