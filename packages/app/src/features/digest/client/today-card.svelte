<!--
	SPDX-License-Identifier: AGPL-3.0-or-later
	SPDX-FileCopyrightText: 2026 The stockpot authors
-->
<script lang="ts">
	import {
		Card,
		CardAction,
		CardActions,
		CardBlock,
		CardSummary,
		CardTitle,
		CardTop,
	} from '@stockpot/ui/card'
	import { CategoryChip } from '@stockpot/ui/category'
	import { Icon, type IconName } from '@stockpot/ui/icon'
	import { Badge, FlagBadge } from '@stockpot/ui/status-badge'

	import { categoryLook } from '#/lib/category-look'
	import { t, type Locale } from '#/lib/i18n'

	import type { TodayAction, TodayCard } from '../shared/today'
	import { dismissSwipeTray, swipe, swipeCommitPx, swipeTrayPx } from './swipe'
	import { cardActions, reasonLabel } from './today-model'

	interface Props {
		card: TodayCard
		locale: Locale
		timeZone: string
		disabled: boolean
		tabStop: boolean
		trayOpen: boolean
		onOpenTray: () => void
		onCloseTray: () => void
		onAct: (action: TodayAction) => void
		onFocus: () => void
		onKey: (event: KeyboardEvent) => void
	}

	const {
		card,
		locale,
		timeZone,
		disabled,
		tabStop,
		trayOpen,
		onOpenTray,
		onCloseTray,
		onAct,
		onFocus,
		onKey,
	}: Props = $props()

	const strings = $derived(t(locale).today)

	const category = $derived(card.category)

	const look = $derived(category === null ? null : categoryLook(category.color, category.icon))

	const reason = $derived(card.reason)

	const reasonIcons = { repeat: 'retry', leaves: 'clock', researchNow: 'bolt' } as const

	const actionIcons = {
		understood: 'check',
		deeper: 'deeper',
		kept: 'bookmark',
		dismissed: 'trash',
	} as const satisfies Record<TodayAction, IconName>

	const drag = swipe({
		isDisabled: () => disabled,
		isOpen: () => trayOpen,
		onOpen: () => onOpenTray(),
		onClose: () => onCloseTray(),
		onUnderstood: () => onAct('understood'),
	})

	const dismiss = dismissSwipeTray(() => onCloseTray())
</script>

<div
	class="relative isolate overflow-hidden rounded-lg shadow-(--shadow-card)"
	style:--swipe-button={`${swipeCommitPx}px`}
	style:--swipe-open={`${-swipeTrayPx}px`}
	{@attach trayOpen ? dismiss : undefined}
>
	<div
		aria-hidden="true"
		class="absolute inset-y-0 left-0 grid w-(--swipe-button) place-content-center justify-items-center gap-1 bg-accent font-ui text-caption text-on-accent"
	>
		<Icon name="check" size={20} />
		{strings.actions.understood}
	</div>
	<div
		data-swipe-tray
		class="absolute inset-y-0 right-0 flex"
		inert={!trayOpen}
		aria-hidden={!trayOpen}
	>
		<button
			type="button"
			class="grid w-(--swipe-button) cursor-pointer place-content-center justify-items-center gap-1 bg-accent-soft font-ui text-caption text-accent-ink focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-focus"
			onclick={() => onAct('kept')}
			{disabled}
		>
			<Icon name="bookmark" size={20} />
			{strings.actions.kept}
		</button>
		<button
			type="button"
			class="grid w-(--swipe-button) cursor-pointer place-content-center justify-items-center gap-1 bg-danger font-ui text-caption text-on-danger focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-focus"
			onclick={() => onAct('dismissed')}
			{disabled}
		>
			<Icon name="trash" size={20} />
			{strings.actions.dismissed}
		</button>
	</div>
	<div
		{@attach drag}
		data-open={trayOpen || undefined}
		class="relative translate-x-[min(var(--swipe-button),var(--swipe-drag,var(--swipe-rest,0px)))] touch-pan-y rounded-lg bg-surface transition-transform duration-(--duration-fast) ease-standard select-none data-open:[--swipe-rest:var(--swipe-open)] motion-reduce:transition-none [&[style*='--swipe-drag']]:transition-none"
	>
		<Card
			compact
			{disabled}
			class="focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus aria-disabled:opacity-100!"
			id={`today-note-${card.noteId}`}
			aria-label={card.title}
			aria-keyshortcuts={disabled
				? 'ArrowUp ArrowDown Enter'
				: `ArrowUp ArrowDown Enter G ${card.canGoDeeper ? 'D ' : ''}S Backspace Delete`}
			tabindex={tabStop ? 0 : -1}
			onfocusin={onFocus}
			onkeydown={onKey}
		>
			<CardTop meta={strings.minutes.replace('{minutes}', String(card.minutes))}>
				{#if category !== null && look !== null}
					<CategoryChip {...look} size="sm" variant="label">{category.name}</CategoryChip>
				{/if}
				{#if reason !== null}
					<Badge icon={reasonIcons[reason.kind]} class="border-line-strong! bg-transparent!">
						{reasonLabel({ reason, canGoDeeper: card.canGoDeeper }, locale, timeZone)}
					</Badge>
				{/if}
				{#if card.isPrivate}
					<Badge icon="lock">{strings.private}</Badge>
				{/if}
				{#if card.flag !== null}
					<FlagBadge flag={card.flag}>{strings[card.flag]}</FlagBadge>
				{/if}
			</CardTop>
			<CardTitle>{card.title}</CardTitle>
			{#if card.sense !== null}
				<CardSummary>{card.sense}</CardSummary>
			{/if}
			{#if card.block !== null}
				<CardBlock heading={card.block.heading}>
					<p>{card.block.text}</p>
					{#if card.block.example !== null}
						<p class="text-ink-2 italic">{card.block.example}</p>
					{/if}
				</CardBlock>
			{/if}
			<a
				href={`/notes/${card.noteId}`}
				aria-label={`${strings.readCard}: ${card.title}`}
				class="-my-1 inline-flex min-h-8 items-center gap-1 self-start rounded-xs px-1 font-ui text-body-compact font-semibold text-accent-ink focus-visible:outline-2 focus-visible:outline-focus"
			>
				{strings.readCard}
				<Icon name="chevron" size={16} />
			</a>
			<CardActions>
				{#each cardActions(card) as action (action)}
					<CardAction
						icon={actionIcons[action]}
						tone={action === 'understood' ? 'accent' : 'default'}
						onclick={() => onAct(action)}
					>
						{strings.actions[action]}
					</CardAction>
				{/each}
			</CardActions>
		</Card>
	</div>
</div>
