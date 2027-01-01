<!--
	SPDX-License-Identifier: AGPL-3.0-or-later
	SPDX-FileCopyrightText: 2026 The stockpot authors
-->
<script lang="ts">
	import { onMount } from 'svelte'

	import ConfirmDialog from '#/components/confirm-dialog.svelte'
	import type { CardMessages } from '#/lib/i18n/card-en'

	import type { CardView } from '../shared/card-view'
	import { actionControls } from './card-action-controls'
	import type { CardAction } from './card-actions'
	import CardActionsBar from './card-actions-bar.svelte'
	import type { CardController } from './card-controller.svelte'
	import CardGone from './card-gone.svelte'
	import { cardMarkdown } from './card-markdown'
	import { canArchive, type ScreenContext } from './card-screen'
	import {
		browserDevice,
		canShareText,
		copyCard,
		shareCard,
		shareToast,
		type SharedCard,
		type ShareDevice,
		type ShareOutcome,
	} from './card-share'
	import CardToast from './card-toast.svelte'
	import CategorySheet from './category-sheet.svelte'
	import MoreSheet from './more-sheet.svelte'
	import NoteCard from './note-card.svelte'

	type Category = NonNullable<CardView['category']>

	interface Props {
		controller: CardController
		categories: readonly Category[]
		context: ScreenContext
		statuses: Readonly<Record<CardView['note']['status'], string>>
		placement: 'page' | 'pane'
		moreOpen: boolean
	}

	let {
		controller,
		categories,
		context,
		statuses,
		placement,
		moreOpen = $bindable(false),
	}: Props = $props()

	const strings: CardMessages = $derived(context.strings)

	const busy = $derived(!controller.canAct)

	let categoryOpen = $state(false)

	/** The note whose delete waits for a yes. By id, so the question never moves to another card. */
	let deletingId = $state<number | null>(null)

	// The server cannot know it, so the first render has no Share.
	let canShare = $state(false)

	onMount(() => {
		canShare = canShareText(browserDevice())
	})

	// The dialogs leave the page with their card, and must not open again on the next one.
	$effect(() => {
		if (controller.state.kind !== 'card') {
			moreOpen = false
			categoryOpen = false
			deletingId = null
		}
	})

	const shared = $derived.by((): SharedCard | null => {
		const { state } = controller

		if (state.kind !== 'card' || controller.layout === null) {
			return null
		}

		const text = cardMarkdown(state.view, controller.layout, context)

		return text === null ? null : { title: state.view.note.text, text }
	})

	async function send(
		how: (device: ShareDevice, card: SharedCard) => Promise<ShareOutcome>,
	): Promise<void> {
		if (shared === null) {
			return
		}

		const toast = shareToast(await how(browserDevice(), shared), strings)

		if (toast !== null) {
			controller.toasts.show(toast.title, toast.tone)
		}
	}

	function run(action: CardAction) {
		controller.run(action).catch(() => null)
	}
</script>

<div aria-busy={controller.loading || undefined} class="flex flex-col gap-4">
	{#if controller.state.kind === 'card' && controller.layout !== null}
		{@const noteId = controller.state.view.note.id}
		<NoteCard
			view={controller.state.view}
			layout={controller.layout}
			{context}
			{statuses}
			headingLevel={placement === 'page' ? 1 : 2}
			{busy}
			onbutton={(control) => {
				if (control.action === null) {
					categoryOpen = true
				} else {
					run(control.action)
				}
			}}
		/>
		{#if controller.layout.actions !== null}
			<CardActionsBar
				controls={actionControls(controller.layout, strings, controller.canAct)}
				label={strings.actions}
				{placement}
				{busy}
				onaction={(control) => {
					run(control.action)
				}}
			/>
		{/if}
		<!-- Before the dialogs it opens: it closes first, so the focus later returns to the More button. -->
		<MoreSheet
			{strings}
			{canShare}
			hasAnswer={shared !== null}
			deeper={controller.layout.deeper}
			canArchive={canArchive(controller.state.view)}
			canDelete={controller.layout.actions !== null}
			disabled={busy}
			bind:open={moreOpen}
			ondeeper={() => {
				run({ kind: 'deeper' })
			}}
			onshare={async () => send(shareCard)}
			oncopy={async () => send(copyCard)}
			oncategory={() => {
				categoryOpen = true
			}}
			onarchive={() => {
				run({ kind: 'archive' })
			}}
			ondelete={() => {
				deletingId = noteId
			}}
		/>
		<ConfirmDialog
			open={deletingId === noteId}
			title={strings.deleteTitle}
			text={strings.deleteText}
			confirmLabel={strings.delete}
			cancelLabel={strings.cancel}
			canConfirm={!busy}
			onconfirm={() => {
				deletingId = null
				run({ kind: 'delete' })
			}}
			oncancel={() => {
				deletingId = null
			}}
		/>
		<CategorySheet
			{categories}
			currentId={controller.state.view.category?.id ?? null}
			{strings}
			disabled={busy}
			bind:open={categoryOpen}
			onmove={(category) => {
				run({ kind: 'move', categoryId: category.id, categoryName: category.name })
			}}
		/>
	{:else}
		<CardGone
			state={controller.state.kind === 'card' ? { kind: 'empty' } : controller.state}
			{strings}
			backLink={placement === 'page'}
			busy={controller.running === 'undo'}
			onundo={() => {
				run({ kind: 'undo' })
			}}
			onretry={() => {
				controller.retry().catch(() => null)
			}}
		/>
	{/if}
</div>

<CardToast toast={controller.toasts.current} />
