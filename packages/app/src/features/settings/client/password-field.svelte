<!--
	SPDX-License-Identifier: AGPL-3.0-or-later
	SPDX-FileCopyrightText: 2026 The stockpot authors
-->
<script lang="ts">
	import { Button } from '@stockpot/ui/button'
	import { Icon } from '@stockpot/ui/icon'

	interface Props {
		label: string
		name: string
		autocomplete: 'new-password' | 'current-password'
		/** The Show and Hide button's names. */
		labels: { show: string; hide: string }
		hint?: string | null
		error?: string | null
		minlength?: number
		/** Draws the Show button; a field without it needs no hydration. */
		reveal?: boolean
	}

	const {
		label,
		name,
		autocomplete,
		labels,
		hint = null,
		error = null,
		minlength,
		reveal = true,
	}: Props = $props()

	const id = $props.id()

	let shown = $state(false)

	const describedBy = $derived(
		[error === null ? null : `${id}-error`, hint === null ? null : `${id}-hint`]
			.filter((part) => part !== null)
			.join(' ') || undefined,
	)
</script>

<!--
	DES-5 `.sfield` with a password. The input has no bound value, so hydrating the island never wipes
	what was typed before it; Show only switches the input's type.
-->
<div class="flex flex-col gap-1.5 font-ui">
	<label for={`${id}-input`} class="text-field-label text-ink-2">{label}</label>
	<div
		class="flex min-h-12 items-center gap-2 rounded-md border border-line-strong bg-surface outline-focus focus-within:border-accent has-[input:focus-visible]:outline-2 has-[input:focus-visible]:outline-offset-2 data-error:border-danger"
		data-error={error === null ? undefined : ''}
	>
		<input
			id={`${id}-input`}
			type={shown ? 'text' : 'password'}
			{name}
			{autocomplete}
			{minlength}
			required
			spellcheck="false"
			autocapitalize="off"
			aria-invalid={error === null ? undefined : true}
			aria-describedby={describedBy}
			class="min-h-11 w-full min-w-0 flex-1 bg-transparent px-3.5 py-2.5 text-body text-ink outline-none"
		/>
		{#if reveal}
			<Button
				variant="ghost"
				size="sm"
				class="me-1"
				aria-controls={`${id}-input`}
				aria-pressed={shown}
				onclick={() => {
					shown = !shown
				}}
			>
				{shown ? labels.hide : labels.show}
			</Button>
		{/if}
	</div>
	{#if error !== null}
		<p
			id={`${id}-error`}
			role="alert"
			class="mx-0.5 flex items-center gap-1.5 text-detail font-medium text-danger-ink"
		>
			<Icon name="alert" class="size-4 shrink-0" />
			{error}
		</p>
	{/if}
	{#if hint !== null}
		<p id={`${id}-hint`} class="mx-0.5 text-detail text-ink-2">{hint}</p>
	{/if}
</div>
