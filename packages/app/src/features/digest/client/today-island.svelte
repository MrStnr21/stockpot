<!--
	SPDX-License-Identifier: AGPL-3.0-or-later
	SPDX-FileCopyrightText: 2026 The stockpot authors
-->
<script lang="ts">
	import { Button } from '@stockpot/ui/button'
	import { EmptyState } from '@stockpot/ui/empty-state'
	import { Toast, ToastAction } from '@stockpot/ui/toast'
	import { onMount, tick, untrack } from 'svelte'

	import { announceNotesChanged } from '#/lib/events'
	import { t, type Locale } from '#/lib/i18n'

	import type { TodayAction, TodayView } from '../shared/today'
	import AllRead from './all-read.svelte'
	import DoneList from './done-list.svelte'
	import { rovingNoteId, todayKey } from './keys'
	import { createTodayApi } from './today-api'
	import TodayCard from './today-card.svelte'
	import { TodayController } from './today-controller.svelte'
	import { cardActions } from './today-model'
	import TodayProgress from './today-progress.svelte'
	import TomorrowBox from './tomorrow-box.svelte'

	interface Props {
		initial: TodayView
		locale: Locale
		now: string
	}

	const { initial, locale, now }: Props = $props()

	const controller = new TodayController(
		untrack(() => initial),
		createTodayApi({ fetch: (url, init) => globalThis.fetch(url, init) }),
	)

	const state = $derived(controller.state)

	const strings = $derived(t(locale))

	const day = $derived(state.view.digest?.day)

	const date = $derived(
		new Intl.DateTimeFormat(locale, {
			weekday: 'long',
			day: 'numeric',
			month: 'long',
			timeZone: day === undefined ? state.view.timeZone : 'UTC',
		}).format(new Date(day ?? now)),
	)

	const openIds = $derived(state.openItems.map(({ card }) => card.noteId))

	let preferred = $state<number | null>(null)

	let heading = $state<HTMLHeadingElement>()

	const tabStop = $derived(rovingNoteId(openIds, preferred))

	/** The keys panel names Deeper only while a card on the page offers it. */
	const keys = $derived([
		{ keys: ['↑', '↓'], label: strings.today.keysMove },
		{ keys: ['↵'], label: strings.today.readCard },
		{ keys: ['G'], label: strings.today.actions.understood },
		...(state.openItems.some(({ card }) => card.canGoDeeper)
			? [{ keys: ['D'], label: strings.today.actions.deeper }]
			: []),
		{ keys: ['S'], label: strings.today.actions.kept },
		{ keys: ['⌫'], label: strings.today.actions.dismissed },
	])

	const moreDisabled = $derived(state.offline || state.view.digest === null)

	onMount(() => controller.mount())

	/* The sidebar lists the same notes with their statuses, so it hears of every action. */
	async function act(noteId: number, action: TodayAction) {
		await controller.act(noteId, action)
		announceNotesChanged()
	}

	async function undo(noteId: number) {
		await controller.undo(noteId)
		announceNotesChanged()
	}

	const more = controller.more.bind(controller)

	function focusCard(noteId: number): void {
		document.querySelector<HTMLElement>(`#today-note-${noteId}`)?.focus()
	}

	function canAct(noteId: number, action: TodayAction): boolean {
		const item = state.openItems.find(({ card }) => card.noteId === noteId)

		return item !== undefined && cardActions(item.card).includes(action)
	}

	async function handleKey(event: KeyboardEvent, noteId: number): Promise<void> {
		const intent = todayKey(event, noteId, openIds)

		if (intent === null || event.defaultPrevented) {
			return
		}

		event.preventDefault()

		if (intent.kind === 'focus') {
			focusCard(intent.noteId)
		} else if (intent.kind === 'read') {
			globalThis.location.assign(`/notes/${intent.noteId}`)
		} else if (
			intent.kind === 'act' &&
			canAct(noteId, intent.action) &&
			!state.offline &&
			!controller.isBusy(noteId) &&
			!event.repeat
		) {
			const index = openIds.indexOf(noteId)
			preferred = openIds[index + 1] ?? openIds[index - 1] ?? null
			const acted = act(noteId, intent.action)

			await tick()

			if (tabStop === null) {
				heading?.focus()
			} else {
				focusCard(tabStop)
			}

			await acted
		}
	}
</script>

<div class="flex min-w-0 flex-col gap-4">
	<header class="flex flex-col gap-0.5 pt-2">
		<time datetime={day} class="font-ui text-caption text-ink-3">{date}</time>
		<h1
			bind:this={heading}
			tabindex="-1"
			class="font-ui text-title-l focus-visible:outline-2 focus-visible:outline-focus"
		>
			{strings.today.title}
		</h1>
	</header>
	{#if state.progress.total === 0}
		<EmptyState icon="sun" title={strings.today.emptyTitle}>
			{strings.today.empty.replace('{time}', state.view.digestTime)}
			{#snippet action()}
				<Button href="/add">{strings.today.addNote}</Button>
			{/snippet}
		</EmptyState>
	{:else}
		<div class="xl:hidden">
			<TodayProgress progress={state.progress} {locale} />
		</div>
		{#if state.progress.allRead}
			<AllRead
				view={state.view}
				{locale}
				offline={moreDisabled}
				loading={state.addingMore}
				onMore={more}
			/>
		{:else}
			{#if state.openTrayId !== null}
				<p class="sr-only">{strings.today.swiping}</p>
			{/if}
			<ul class="flex flex-col gap-3">
				{#each state.openItems as { card } (card.noteId)}
					<li class="min-w-0">
						<TodayCard
							{card}
							{locale}
							timeZone={state.view.timeZone}
							disabled={state.offline || controller.isBusy(card.noteId)}
							tabStop={tabStop === card.noteId}
							trayOpen={state.openTrayId === card.noteId}
							onOpenTray={() => controller.openTray(card.noteId)}
							onCloseTray={() => controller.closeTray()}
							onAct={(action) => act(card.noteId, action)}
							onFocus={() => {
								preferred = card.noteId
							}}
							onKey={(event) => handleKey(event, card.noteId)}
						/>
					</li>
				{/each}
			</ul>
		{/if}
		{#if state.doneItems.length > 0}
			<DoneList
				items={state.doneItems}
				{locale}
				offline={state.offline}
				isBusy={(noteId) => controller.isBusy(noteId)}
				onUndo={undo}
			/>
		{/if}
		{#if !state.progress.allRead && state.view.tomorrow.count > 0}
			<div class="xl:hidden">
				<TomorrowBox
					tomorrow={state.view.tomorrow}
					limit={state.view.limit}
					strings={strings.today}
					offline={moreDisabled}
					loading={state.addingMore}
					onMore={more}
				/>
			</div>
		{/if}
		<aside
			data-shell-aside
			aria-label={strings.today.title}
			class="fixed inset-y-0 right-0 z-4 hidden w-aside flex-col gap-5 overflow-y-auto border-l border-line bg-canvas px-6 pt-14 pb-6 xl:flex"
		>
			<h2 class="font-ui text-kicker text-ink-3 uppercase">{strings.today.title}</h2>
			<TodayProgress progress={state.progress} {locale} aside />
			{#if !state.progress.allRead && state.view.tomorrow.count > 0}
				<TomorrowBox
					tomorrow={state.view.tomorrow}
					limit={state.view.limit}
					strings={strings.today}
					offline={moreDisabled}
					loading={state.addingMore}
					onMore={more}
					aside
				/>
			{/if}
			<section class="flex flex-col gap-2">
				<h2 class="font-ui text-kicker text-ink-3 uppercase">{strings.today.keysTitle}</h2>
				<dl class="flex flex-col gap-2 font-ui text-body-s text-ink-2">
					{#each keys as row (row.label)}
						<div class="flex items-center gap-2">
							<dt class="flex gap-1">
								{#each row.keys as key (key)}
									<kbd
										class="grid size-5.5 place-items-center rounded-xs bg-fill-strong font-ui text-caption"
									>
										{key}
									</kbd>
								{/each}
							</dt>
							<dd>{row.label}</dd>
						</div>
					{/each}
				</dl>
			</section>
		</aside>
	{/if}
</div>

{#if state.toast !== null}
	<div class="fixed inset-x-4 bottom-20 z-10 mx-auto max-w-column md:bottom-6">
		<Toast tone="error">
			{strings.today.toasts[state.toast.kind]}
			{#snippet action()}
				<ToastAction onclick={() => controller.dismissToast()}>{strings.card.close}</ToastAction>
			{/snippet}
		</Toast>
	</div>
{/if}
