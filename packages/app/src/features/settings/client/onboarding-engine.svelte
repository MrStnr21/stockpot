<!--
	SPDX-License-Identifier: AGPL-3.0-or-later
	SPDX-FileCopyrightText: 2026 The stockpot authors
-->
<script lang="ts">
	import { Button } from '@stockpot/ui/button'
	import { Icon } from '@stockpot/ui/icon'
	import { onMount, tick } from 'svelte'

	import { geminiKeyUrl } from '../shared/links'
	import { EngineTester } from './engine-tester.svelte'
	import {
		OnboardingKey,
		type EngineState,
		type OnboardingKeyStrings,
	} from './onboarding-key.svelte'
	import { createSettingsApi } from './settings-api'

	interface Props {
		/** Whether a Gemini key is saved: the page never knows the key itself. */
		keySaved: boolean
		geminiState: EngineState
		strings: OnboardingKeyStrings
		locale: string
		timeZone: string
	}

	const { keySaved, geminiState, strings, locale, timeZone }: Props = $props()

	const id = $props.id()

	const engine = $derived(strings.engine)

	let input = $state<HTMLInputElement>()

	// Sends `choice=done` with the page's form once the key works.
	let advancing = $state(false)

	let canPaste = $state(false)

	const api = createSettingsApi()

	// The first props seed the step; it owns the key's state after them.
	const key = new OnboardingKey({
		api,
		tester: new EngineTester({ api }),
		keySaved,
		geminiState,
		strings,
		locale,
		timeZone,
		advance: async () => {
			advancing = true
			await tick()
			input?.form?.requestSubmit()
		},
	})

	const describedBy = $derived(
		[key.note === null ? null : `${id}-note`, key.rejected ? null : `${id}-hint`]
			.filter((part) => part !== null)
			.join(' ') || undefined,
	)

	onMount(() => {
		canPaste = 'clipboard' in navigator && 'readText' in navigator.clipboard
	})
</script>

<!--
	DES-5 390-02/03: the key field, Continue and Skip. The field has no name, so the page's form never
	posts the key; Enter presses Continue instead of the form's first submit button, which is Skip.
-->
<div class="flex flex-col gap-1.5 font-ui">
	<label for={`${id}-key`} class="text-field-label text-ink-2">{engine.label}</label>
	<div
		class="flex min-h-12 items-center gap-2 rounded-md border border-line-strong bg-surface outline-focus focus-within:border-accent has-[input:focus-visible]:outline-2 has-[input:focus-visible]:outline-offset-2 data-error:border-danger"
		data-error={key.rejected ? '' : undefined}
	>
		<input
			bind:this={input}
			id={`${id}-key`}
			type="password"
			autocomplete="off"
			spellcheck="false"
			autocapitalize="off"
			placeholder={engine.placeholder}
			aria-invalid={key.rejected || undefined}
			aria-describedby={describedBy}
			bind:value={key.value}
			onkeydown={async (event) => {
				if (event.key === 'Enter') {
					event.preventDefault()
					await key.press()
				}
			}}
			class="min-h-11 w-full min-w-0 flex-1 bg-transparent px-3.5 py-2.5 font-mono text-body text-ink outline-none placeholder:font-ui placeholder:text-ink-3"
		/>
		{#if canPaste}
			<Button
				variant="ghost"
				size="sm"
				class="me-1"
				onclick={async () => key.paste(async () => navigator.clipboard.readText())}
			>
				{engine.paste}
			</Button>
		{/if}
	</div>
	{#if key.note?.tone === 'error'}
		<p
			id={`${id}-note`}
			role="alert"
			class="mx-0.5 flex items-center gap-1.5 text-detail font-medium text-danger-ink"
		>
			<Icon name="alert" class="size-4 shrink-0" />
			{key.note.text}
		</p>
	{/if}
	<div aria-live="polite">
		{#if key.note?.tone === 'info'}
			<p id={`${id}-note`} class="mx-0.5 text-detail text-ink-2">{key.note.text}</p>
		{/if}
	</div>
	{#if !key.rejected}
		<p id={`${id}-hint`} class="mx-0.5 text-detail text-ink-2">
			{key.keySaved ? engine.savedHint : engine.hint}
		</p>
	{/if}
</div>
{#if !key.rejected}
	<!-- DES-5 `.onb-how` with one row, a link as a whole: it opens Google AI Studio. -->
	<div class="flex flex-col rounded-lg border border-line bg-surface p-4">
		<a
			href={geminiKeyUrl}
			target="_blank"
			rel="noopener noreferrer"
			class="flex items-center gap-3 rounded-sm font-ui text-body-compact text-ink outline-focus focus-visible:outline-2 focus-visible:outline-offset-2"
		>
			<span class="grid size-9 shrink-0 place-items-center rounded-sm bg-fill text-ink">
				<Icon name="external" class="size-5" />
			</span>
			<span>{engine.getKeyPre}<b class="font-semibold">{engine.getKeyLink}</b></span>
		</a>
	</div>
{/if}
<div class="mt-auto flex flex-col gap-2 md:mt-1.5">
	{#if advancing}
		<input type="hidden" name="choice" value="done" />
	{/if}
	<Button
		size="lg"
		block
		loading={key.waiting}
		disabled={!key.canContinue}
		onclick={async () => key.press()}
	>
		{key.label}
	</Button>
	<!-- A plain submit: it works before the island loads and while a test runs. -->
	<Button type="submit" name="choice" value="skip" variant="ghost" size="lg" block>
		{engine.skip}
	</Button>
</div>
