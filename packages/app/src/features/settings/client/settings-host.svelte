<!--
	SPDX-License-Identifier: AGPL-3.0-or-later
	SPDX-FileCopyrightText: 2026 The stockpot authors
-->
<script lang="ts">
	import { onMount } from 'svelte'

	import ConfirmDialog from '#/components/confirm-dialog.svelte'
	import type { SettingsMessages } from '#/lib/i18n/settings-en'

	import { SettingsDialog } from './settings-dialog'

	interface Props {
		strings: SettingsMessages['leave']
	}

	const { strings }: Props = $props()

	let leave = $state.raw<(() => void) | null>(null)

	onMount(() => {
		const dialog = new SettingsDialog({
			ask: (answer) => {
				leave = answer
			},
			dismiss: () => {
				leave = null
			},
		})

		return () => {
			dialog.destroy()
		}
	})
</script>

<ConfirmDialog
	open={leave !== null}
	title={strings.title}
	text={strings.text}
	confirmLabel={strings.confirm}
	cancelLabel={strings.cancel}
	onconfirm={() => {
		const go = leave

		leave = null
		go?.()
	}}
	oncancel={() => {
		leave = null
	}}
/>
