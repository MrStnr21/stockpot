<!--
	SPDX-License-Identifier: AGPL-3.0-or-later
	SPDX-FileCopyrightText: 2026 The stockpot authors
-->
<script lang="ts">
	import { Button } from '@stockpot/ui/button'
	import { Icon } from '@stockpot/ui/icon'
	import { List } from '@stockpot/ui/list'
	import { Badge } from '@stockpot/ui/status-badge'

	import type { Locale } from '#/lib/i18n'
	import type { Messages } from '#/lib/i18n/en'

	interface Props {
		title: string
		range: string
		locale: Locale
		back: string
		strings: Pick<Messages['today'], 'week' | 'private'>
		summary: {
			readonly added: number
			readonly read: number
			readonly kept: number
			readonly archived: { readonly unread: number; readonly unseen: number }
			readonly mornings: readonly { readonly day: string; readonly opened: boolean | null }[]
			readonly repeats: readonly {
				readonly term: string
				readonly isPrivate: boolean
				readonly times: number
			}[]
		}
	}

	const { title, range, locale, back, strings, summary }: Props = $props()

	const { week } = strings

	const stats = [
		{ label: week.added, detail: week.addedDetail, count: summary.added },
		{ label: week.read, detail: week.readDetail, count: summary.read },
		{ label: week.kept, detail: week.keptDetail, count: summary.kept },
		{
			label: week.archived,
			detail: week.archivedDetail,
			count: summary.archived.unread + summary.archived.unseen,
		},
	]

	const weekday = new Intl.DateTimeFormat(locale, { weekday: 'long', timeZone: 'UTC' })

	const initial = new Intl.DateTimeFormat(locale, { weekday: 'narrow', timeZone: 'UTC' })

	const mornings = summary.mornings.map(({ day, opened }) => {
		const date = new Date(day)

		let state: 'future' | 'opened' | 'missed' = 'future'

		if (opened !== null) {
			state = opened ? 'opened' : 'missed'
		}

		return {
			day,
			label: week[state].replace('{day}', weekday.format(date)),
			initial: initial.format(date),
			state,
		}
	})

	const opened = summary.mornings.filter((morning) => morning.opened === true).length
</script>

<Button href="/" variant="ghost" class="self-start">
	<span class="inline-flex items-center gap-2">
		<Icon name="chevron" class="size-5 rotate-180" />{back}
	</span>
</Button>

<header>
	<p class="text-detail text-ink-2">{range}</p>
	<h1 class="text-title-l">{title}</h1>
</header>

<dl class="grid grid-cols-2 gap-2.5">
	{#each stats as stat (stat.label)}
		<div class="flex flex-col gap-0.5 rounded-lg border border-line bg-surface px-4 py-3.5">
			<dt class="text-label">
				<span>{stat.label}</span>
				<span class="block text-detail text-ink-2">{stat.detail}</span>
			</dt>
			<dd class="order-first font-read text-read-display">{stat.count}</dd>
		</div>
	{/each}
</dl>

<section class="flex flex-col gap-2">
	<h2 class="text-label">{week.mornings}</h2>
	<div class="grid grid-cols-7 justify-items-center gap-1">
		{#each mornings as morning (morning.day)}
			<span
				role="img"
				aria-label={morning.label}
				data-state={morning.state}
				class="grid aspect-square w-full max-w-10 place-items-center rounded-full border border-line-strong text-caption text-ink-3 uppercase data-[state=future]:border-dashed data-[state=opened]:border-accent data-[state=opened]:bg-accent data-[state=opened]:text-on-accent"
			>
				{morning.initial}
			</span>
		{/each}
	</div>
	<p class="text-detail text-ink-2">{week.openedCount.replace('{count}', String(opened))}</p>
</section>

<section class="flex flex-col gap-2">
	<h2 class="text-label">{week.repeats}</h2>
	{#if summary.repeats.length === 0}
		<p class="text-body-s text-ink-2">{week.noRepeats}</p>
	{:else}
		<List>
			{#each summary.repeats as repeat}
				<li
					class="flex items-start justify-between gap-3 border-b border-line px-3.5 py-3 last:border-b-0"
				>
					<span class="text-list-title wrap-anywhere">
						{repeat.term}
						{#if repeat.isPrivate}
							<Badge icon="lock" class="ms-1 align-middle">{strings.private}</Badge>
						{/if}
					</span>
					<span class="shrink-0 text-label text-ink-2">×{repeat.times}</span>
				</li>
			{/each}
		</List>
	{/if}
</section>

<p class="text-detail text-ink-2">{week.meta}</p>
