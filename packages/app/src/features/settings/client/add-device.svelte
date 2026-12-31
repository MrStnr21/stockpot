<!--
	SPDX-License-Identifier: AGPL-3.0-or-later
	SPDX-FileCopyrightText: 2026 The stockpot authors
-->
<script lang="ts">
	import { Button } from '@stockpot/ui/button'
	import { TextField } from '@stockpot/ui/text-field'
	import { onDestroy } from 'svelte'

	import { visit } from '#/lib/events'
	import type { SettingsMessages } from '#/lib/i18n/settings-en'

	import type { ShortcutPairing } from '../shared/shortcut-pairing'
	import { NewDevice } from './devices-controller.svelte'
	import { createSettingsApi } from './settings-api'
	import SettingsToast from './settings-toast.svelte'
	import { SettingsToasts } from './settings-toasts.svelte'

	interface Props {
		strings: Pick<SettingsMessages, 'devices' | 'errors' | 'shortcut'>
		shortcut?: Extract<ShortcutPairing, { kind: 'ready' }>
		onboarding?: { skip: string }
	}

	const { strings, shortcut, onboarding }: Props = $props()

	const id = $props.id()

	const toasts = new SettingsToasts()

	const added = new NewDevice({
		api: createSettingsApi(),
		toasts,
		strings: {
			...strings.errors,
			copyFailed: shortcut === undefined ? strings.errors.copyFailed : strings.shortcut.copyFailed,
		},
		shortcut,
	})

	const credential = $derived(added.credential)

	function done() {
		added.done()
		visit('/settings/devices')
	}

	async function copyAndInstall() {
		await added.copyAndInstall(navigator.clipboard, (url) =>
			window.open(url, '_blank', 'noopener,noreferrer'),
		)
	}

	// Leaving the page drops the token with the component.
	onDestroy(() => {
		added.done()
		toasts.destroy()
	})
</script>

<svelte:window onpagehide={() => added.done()} />

{#if credential === null ? added.name.trim() !== '' : !added.copied}
	<span hidden data-unsaved></span>
{/if}

<!-- DES-5 390-09: a name, then the token, shown once. -->
<form
	class="flex flex-col gap-1.5"
	onsubmit={async (event) => {
		event.preventDefault()
		await added.create()
	}}
>
	<TextField
		label={strings.devices.name}
		bind:value={added.name}
		maxlength={100}
		required
		disabled={credential !== null}
		hint={strings.devices.nameHint}
	/>
	{#if added.error !== null}
		<p role="alert" class="mx-0.5 font-ui text-detail font-medium text-danger-ink">{added.error}</p>
	{/if}
	{#if credential === null}
		<Button type="submit" block class="mt-3" loading={added.creating} disabled={!added.canCreate}>
			{strings.devices.create}
		</Button>
	{/if}
</form>

{#if credential !== null}
	<section
		aria-labelledby={`${id}-token`}
		class="flex flex-col gap-2.5 rounded-lg bg-fill px-4 py-3.5 font-ui"
	>
		<h2 id={`${id}-token`} class="text-field-label text-ink-2">
			{shortcut === undefined ? strings.devices.token : strings.shortcut.setupCode}
		</h2>
		<code class="font-mono text-body font-medium tracking-wide break-all text-ink">
			{credential}
		</code>
		<div class="flex flex-wrap gap-2">
			{#if shortcut !== undefined}
				<Button size="sm" icon="external" onclick={copyAndInstall}>
					{strings.shortcut.copyAndInstall}
				</Button>
			{/if}
			<Button
				variant="ghost"
				size="sm"
				icon="copy"
				onclick={async () => added.copy(navigator.clipboard)}
			>
				{strings.devices.copy}
			</Button>
		</div>
		<p class="text-detail text-ink-2">
			{shortcut === undefined ? strings.devices.tokenHint : strings.shortcut.setupCodeHint}
		</p>
	</section>
{/if}

{#if onboarding !== undefined}
	<form
		method="post"
		action="/onboarding"
		class="mt-auto flex flex-col gap-2 md:mt-1.5"
		onformdata={() => added.done()}
	>
		<input type="hidden" name="step" value="shortcut" />
		{#if added.copied}
			<Button type="submit" name="choice" value="done" size="lg" block>
				{strings.devices.done}
			</Button>
		{/if}
		<Button type="submit" name="choice" value="skip" variant="ghost" size="lg" block>
			{onboarding.skip}
		</Button>
	</form>
{:else if credential !== null}
	<Button block onclick={done}>{strings.devices.done}</Button>
{/if}

<p class="sr-only" aria-live="polite">{added.copied ? strings.devices.copied : ''}</p>

<SettingsToast toast={toasts.current} />
