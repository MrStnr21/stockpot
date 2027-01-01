<!--
	SPDX-License-Identifier: AGPL-3.0-or-later
	SPDX-FileCopyrightText: 2026 The stockpot authors
-->
<script lang="ts">
	import { Icon } from '@stockpot/ui/icon'
	import { List, ListRow } from '@stockpot/ui/list'
	import { Sheet } from '@stockpot/ui/sheet'

	import type { CardMessages } from '#/lib/i18n/card-en'

	import type { CardLayout } from './card-panel'

	interface Props {
		strings: CardMessages
		/** A word's next level; `null` for a card that has none. */
		deeper: CardLayout['deeper']
		/** The browser has a share sheet; without one, copying is the way to share. */
		canShare: boolean
		/** The card shows an answer that can be shared or copied. */
		hasAnswer: boolean
		canDelete: boolean
		canArchive: boolean
		disabled: boolean
		open: boolean
		ondeeper: () => void
		onshare: () => void
		oncopy: () => void
		oncategory: () => void
		onarchive: () => void
		ondelete: () => void
	}

	let {
		strings,
		deeper,
		canShare,
		hasAnswer,
		canDelete,
		canArchive,
		disabled,
		open = $bindable(false),
		ondeeper,
		onshare,
		oncopy,
		oncategory,
		onarchive,
		ondelete,
	}: Props = $props()
</script>

<Sheet title={strings.more} closeLabel={strings.close} bind:open>
	<List>
		{#if deeper !== null}
			<ListRow
				title={strings.deeper}
				disabled={disabled || deeper.disabled}
				onclick={() => {
					open = false
					ondeeper()
				}}
			>
				{#snippet lead()}
					<Icon name="deeper" />
				{/snippet}
			</ListRow>
		{/if}
		{#if hasAnswer}
			{#if canShare}
				<ListRow
					title={strings.share}
					{disabled}
					onclick={() => {
						onshare()
						open = false
					}}
				>
					{#snippet lead()}
						<Icon name="share" />
					{/snippet}
				</ListRow>
			{/if}
			<ListRow
				title={strings.copyMarkdown}
				{disabled}
				onclick={() => {
					oncopy()
					open = false
				}}
			>
				{#snippet lead()}
					<Icon name="copy" />
				{/snippet}
			</ListRow>
		{/if}
		<ListRow
			title={strings.changeCategory}
			{disabled}
			onclick={() => {
				open = false
				oncategory()
			}}
		>
			{#snippet lead()}
				<Icon name="list" />
			{/snippet}
		</ListRow>
		{#if canArchive}
			<ListRow
				title={strings.archive}
				{disabled}
				onclick={() => {
					open = false
					onarchive()
				}}
			>
				{#snippet lead()}
					<Icon name="archive" />
				{/snippet}
			</ListRow>
		{/if}
	</List>
	{#if canDelete}
		<!-- Apart from the rest, so that a tap meant for another row does not land on it. -->
		<List>
			<ListRow
				title={strings.delete}
				{disabled}
				onclick={() => {
					open = false
					ondelete()
				}}
			>
				{#snippet lead()}
					<Icon name="trash" class="text-danger-ink" />
				{/snippet}
			</ListRow>
		</List>
	{/if}
</Sheet>
