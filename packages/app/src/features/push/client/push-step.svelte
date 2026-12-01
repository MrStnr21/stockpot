<!--
	SPDX-License-Identifier: AGPL-3.0-or-later
	SPDX-FileCopyrightText: 2026 The stockpot authors
-->
<script lang="ts">
	import { Button } from '@stockpot/ui/button'
	import { onMount, tick } from 'svelte'

	import type { Messages } from '#/lib/i18n/en'

	import { PushController } from './push-controller.svelte'
	import { choiceAfterEnable, pushStepView, type PushStepLabels } from './push-step'

	interface Props {
		/** The instance's VAPID public key, base64url. */
		publicKey: string
		strings: Messages['push']
		labels: PushStepLabels
	}

	const { publicKey, strings, labels }: Props = $props()

	// The key is fixed for the page's life; the controller owns every change after it.
	const controller = new PushController({ publicKey })

	const view = $derived(pushStepView(controller.state, { push: strings, labels }))

	let anchor = $state<HTMLElement>()

	// Sends `choice=done` with the page's form once notifications are on.
	let finished = $state(false)

	async function allow() {
		// Called straight from the tap: Safari on iOS asks for the permission only inside it.
		await controller.enable()

		if (choiceAfterEnable(controller.state) === 'done') {
			finished = true
			await tick()
			anchor?.closest('form')?.requestSubmit()
		}
	}

	onMount(async () => controller.mount())
</script>

<!-- DES-5 390-05's foot, in the page's form: the buttons post the step; Allow asks first. -->
<p bind:this={anchor} class="font-ui text-detail text-ink-2" aria-live="polite">
	{view.message ?? ''}
</p>
{#if finished}
	<input type="hidden" name="choice" value="done" />
{/if}
{#if view.primary?.kind === 'enable'}
	<Button size="lg" block loading={view.primary.busy || finished} onclick={allow}>
		{view.primary.label}
	</Button>
{:else if view.primary?.kind === 'submit'}
	<Button type="submit" name="choice" value={view.primary.choice} size="lg" block>
		{view.primary.label}
	</Button>
{/if}
{#if view.notNow}
	<Button type="submit" name="choice" value="skip" variant="ghost" size="lg" block>
		{labels.notNow}
	</Button>
{/if}
