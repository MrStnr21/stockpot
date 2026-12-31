<!--
	SPDX-License-Identifier: AGPL-3.0-or-later
	SPDX-FileCopyrightText: 2026 The stockpot authors
-->
<script lang="ts">
	import { Icon, type CategoryColor, type IconName } from '../icon'

	interface Props {
		color: CategoryColor
		icon: IconName
	}

	const { color, icon }: Props = $props()

	/* One class per color, not the shared set of all six: a list draws this once a row. */
	const colors: Record<CategoryColor, string> = {
		english: 'text-cat-english',
		ai: 'text-cat-ai',
		tech: 'text-cat-tech',
		concept: 'text-cat-concept',
		idea: 'text-cat-idea',
		other: 'text-cat-other',
	}
</script>

<!-- The category's icon in its own color, without the tile, for rows of one line. -->
<Icon name={icon} size={16} class={`size-4.5 ${colors[color]}`} />
