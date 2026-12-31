<!--
	SPDX-License-Identifier: AGPL-3.0-or-later
	SPDX-FileCopyrightText: 2026 The stockpot authors
-->
<script lang="ts">
	import { Button, IconButton } from '@stockpot/ui/button'
	import { onDestroy, onMount } from 'svelte'

	import { NotesAnnouncer } from '#/lib/events'
	import type { CardMessages } from '#/lib/i18n/card-en'

	import type { CardView } from '../shared/card-view'
	import { CardController } from './card-controller.svelte'
	import { connectCard } from './card-island'
	import { canArchive } from './card-screen'
	import MoreSheet from './more-sheet.svelte'
	import OpenedCard from './opened-card.svelte'

	interface Props {
		initial: CardView
		categories: readonly NonNullable<CardView['category']>[]
		timeZone: string
		batchTime: string
		locale: string
		strings: CardMessages
		statuses: Readonly<Record<CardView['note']['status'], string>>
		/** Where the back chevron leads, when the card was opened from Base. The sidebar lists the notes. */
		back: { readonly href: string; readonly label: string } | null
	}

	const { initial, categories, timeZone, batchTime, locale, strings, statuses, back }: Props =
		$props()

	const announcer = new NotesAnnouncer()

	// The island's props are its starting state; the controller owns every change after that.
	const controller = new CardController({
		initial,
		strings,
		fetch: async (url, init) => fetch(url, init),
		notesChanged: announcer.announce,
	})

	const context = { strings, locale, timeZone, batchTime }

	let moreOpen = $state(false)

	let categoryOpen = $state(false)

	const view = $derived(controller.state.kind === 'card' ? controller.state.view : null)

	onMount(() => connectCard({ controller, announcer, followsList: false }))

	onDestroy(() => {
		controller.destroy()
	})
</script>

<!-- Below 64rem the row sits in the shell's top bar, between the menu and "New note". -->
<div
	class="flex items-center justify-between max-lg:fixed max-lg:inset-x-14 max-lg:top-0 max-lg:z-6 max-lg:h-topbar max-lg:items-end max-lg:pb-1.5 lg:-mx-2 lg:-mt-2 lg:h-11"
>
	{#if back !== null}
		<Button variant="ghost" size="sm" icon="chevron" href={back.href} class="[&_svg]:rotate-180">
			{back.label}
		</Button>
	{/if}
	{#if view !== null}
		<IconButton
			icon="more"
			label={strings.more}
			variant="plain"
			class="ms-auto"
			onclick={() => {
				moreOpen = true
			}}
		/>
	{/if}
</div>

<OpenedCard {controller} {categories} {context} {statuses} placement="page" bind:categoryOpen />

{#if view !== null}
	<MoreSheet
		{strings}
		canArchive={canArchive(view)}
		disabled={!controller.canAct}
		bind:open={moreOpen}
		oncategory={() => {
			categoryOpen = true
		}}
		onarchive={() => {
			controller.run({ kind: 'archive' }).catch(() => null)
		}}
	/>
{/if}
