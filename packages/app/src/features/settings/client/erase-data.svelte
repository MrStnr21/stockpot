<!--
	SPDX-License-Identifier: AGPL-3.0-or-later
	SPDX-FileCopyrightText: 2026 The stockpot authors
-->
<script lang="ts">
	import type { SettingsMessages } from '#/lib/i18n/settings-en'
	import { pagesCacheName } from '#/lib/offline/policy'

	import ConfirmDialog from './confirm-dialog.svelte'
	import PasswordField from './password-field.svelte'
	import { createSettingsApi, type ApiFailure } from './settings-api'

	interface Props {
		strings: SettingsMessages['data']
		passwordLabels: { password: string; show: string; hide: string }
	}

	const { strings, passwordLabels }: Props = $props()

	const api = createSettingsApi({ signIn: () => location.replace('/') })

	let open = $state(false)

	let busy = $state(false)

	let form = $state<HTMLFormElement>()

	let notice = $state<string | null>(null)

	let error = $state<string | null>(null)

	function goToSetup() {
		location.replace('/setup')
	}

	function cancel() {
		if (!busy && notice === null) {
			open = false
			error = null
			form?.reset()
		}
	}

	function eraseError(result: ApiFailure) {
		if (result.code === 'wrong_password') {
			return strings.errors.wrongPassword
		}

		if (result.status === 429) {
			return strings.errors.throttled
		}

		if (result.code === 'busy' || result.code === 'erasing') {
			return strings.errors.busy
		}

		return strings.errors.failed
	}

	async function erase(event: SubmitEvent) {
		event.preventDefault()

		if (form === undefined || busy) {
			return
		}

		const field = form.elements.namedItem('password')

		if (!(field instanceof HTMLInputElement)) {
			return
		}

		const password = field.value

		form.reset()
		error = null
		busy = true
		const result = await api.eraseData(password)

		if (!result.ok) {
			busy = false

			if (result.status === 0 || result.code === 'unreadable') {
				location.replace('/')
			} else if (result.status !== 401) {
				error = eraseError(result)
			}

			return
		}

		await globalThis.caches?.delete(pagesCacheName).catch(() => null)
		const { residue } = result.value

		if (residue.length === 0) {
			goToSetup()

			return
		}

		notice = residue.map((kind) => strings.residue[kind]).join(' ')
		busy = false
	}
</script>

<button
	type="button"
	aria-haspopup="dialog"
	class="flex min-h-13 w-full cursor-pointer items-center border-t border-line bg-surface px-3.5 py-2 text-start font-ui text-body/5.5 font-semibold text-danger-ink outline-focus focus-visible:outline-2 focus-visible:-outline-offset-4 active:bg-fill"
	onclick={() => {
		open = true
	}}
>
	{strings.erase}
</button>

<ConfirmDialog
	{open}
	{busy}
	title={notice === null ? strings.erase : strings.erased}
	text={notice ?? strings.confirm}
	confirmLabel={notice === null ? strings.erase : strings.continue}
	confirmVariant={notice === null ? 'danger' : 'primary'}
	cancelLabel={notice === null ? strings.cancel : null}
	onconfirm={notice === null ? () => form?.requestSubmit() : goToSetup}
	oncancel={cancel}
>
	{#if open && notice === null}
		<form bind:this={form} method="post" onsubmit={erase}>
			<PasswordField
				label={passwordLabels.password}
				labels={passwordLabels}
				name="password"
				autocomplete="current-password"
				{error}
				reveal={false}
			/>
		</form>
	{/if}
</ConfirmDialog>
