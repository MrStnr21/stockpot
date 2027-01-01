<!--
	SPDX-License-Identifier: AGPL-3.0-or-later
	SPDX-FileCopyrightText: 2026 The stockpot authors
-->
<script lang="ts">
	import { IconButton } from '@stockpot/ui/button'
	import { onDestroy, onMount } from 'svelte'

	import { NotesAnnouncer } from '#/lib/events'
	import type { CardMessages } from '#/lib/i18n/card-en'

	import type { CardView } from '../shared/card-view'
	import { CardController } from './card-controller.svelte'
	import { connectCard } from './card-island'
	import OpenedCard from './opened-card.svelte'

	interface Props {
		/** The card of the note the page's URL opened, or `null` for an empty pane. */
		initial: CardView | null
		categories: readonly NonNullable<CardView['category']>[]
		timeZone: string
		batchTime: string
		locale: string
		strings: CardMessages
		statuses: Readonly<Record<CardView['note']['status'], string>>
	}

	const { initial, categories, timeZone, batchTime, locale, strings, statuses }: Props = $props()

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

	const hasCard = $derived(controller.state.kind === 'card')

	onMount(() => connectCard({ controller, announcer, followsList: true }))

	onDestroy(() => {
		controller.destroy()
	})
</script>

<div class="mx-auto w-full max-w-column px-5 pt-10 pb-10 xl:px-0">
	{#if hasCard}
		<div class="-mx-2 -mt-8 flex h-11 items-center justify-end">
			<IconButton
				icon="more"
				label={strings.more}
				variant="plain"
				onclick={() => {
					moreOpen = true
				}}
			/>
		</div>
	{/if}
	<OpenedCard {controller} {categories} {context} {statuses} placement="pane" bind:moreOpen />
</div>
