<script lang="ts">
	// Settings → Home-indeling: order the rows on Home (up/down) and show or hide each one.
	// Per Plex account, synced (see homeLayout.svelte.ts). Works in the Tesla and the Studio look.
	import {
		HOME_ROWS,
		homeLayout,
		moveHomeRow,
		setHomeRowShown,
		resetHomeLayout,
		type HomeRowId
	} from '$lib/stores/homeLayout.svelte';
	import Icon from './Icon.svelte';

	const label = (id: string) => HOME_ROWS.find((r) => r.id === id)?.label ?? id;
	const rows = $derived(homeLayout.order as HomeRowId[]);
	const isDefault = $derived(
		homeLayout.hidden.length === 0 && homeLayout.order.every((id, i) => id === HOME_ROWS[i].id)
	);
</script>

<div class="group">
	<h2>Home-indeling</h2>
	<p class="dim">
		Zet de rijen op Home in je eigen volgorde en verberg wat je niet gebruikt. Geldt voor je Plex-account, op al
		je apparaten. Rijen zonder inhoud verschijnen sowieso niet.
	</p>
	<ol class="list">
		{#each rows as id, i (id)}
			{@const shown = !homeLayout.hidden.includes(id)}
			<li class:off={!shown}>
				<span class="name" id={`home-row-${id}`}>{label(id)}</span>
				<button
					class="ic"
					onclick={() => moveHomeRow(id, -1)}
					disabled={i === 0}
					aria-label={`${label(id)} omhoog`}
				>
					<Icon name="arrow-up" size={20} />
				</button>
				<button
					class="ic"
					onclick={() => moveHomeRow(id, 1)}
					disabled={i === rows.length - 1}
					aria-label={`${label(id)} omlaag`}
				>
					<Icon name="arrow-down" size={20} />
				</button>
				<button
					class="switch"
					role="switch"
					aria-checked={shown}
					aria-labelledby={`home-row-${id}`}
					onclick={() => setHomeRowShown(id, !shown)}
				><span></span></button>
			</li>
		{/each}
	</ol>
	{#if !isDefault}
		<button class="reset" onclick={resetHomeLayout}>Standaardvolgorde herstellen</button>
	{/if}
</div>

<style>
	.list {
		list-style: none;
		margin: 0.75rem 0 0;
		padding: 0;
		border-top: 1px solid var(--border);
	}
	li {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		min-height: var(--tap-min, 44px);
		border-bottom: 1px solid var(--border);
	}
	li.off .name {
		color: var(--text-dim);
		text-decoration: line-through;
	}
	.name {
		flex: 1 1 auto;
		min-width: 0;
		font-weight: 600;
	}
	.ic {
		flex: 0 0 auto;
		width: var(--tap-min, 44px);
		height: var(--tap-min, 44px);
		display: grid;
		place-items: center;
		border-radius: 999px;
		color: var(--text);
	}
	.ic:hover:not(:disabled) {
		background: var(--surface);
	}
	.ic:disabled {
		opacity: 0.25;
		cursor: default;
	}
	.switch {
		flex: 0 0 auto;
		position: relative;
		width: 3.4rem;
		height: var(--tap-min, 44px);
		padding: 0;
		margin-left: 0.25rem;
	}
	.switch::before {
		content: '';
		position: absolute;
		left: 0;
		right: 0;
		top: 50%;
		height: 1.75rem;
		margin-top: -0.875rem;
		border-radius: 999px;
		background: var(--surface);
		border: 1px solid var(--border);
		transition: background 0.15s;
	}
	.switch span {
		position: absolute;
		top: 50%;
		left: 0.2rem;
		width: 1.35rem;
		height: 1.35rem;
		margin-top: -0.675rem;
		border-radius: 50%;
		background: var(--text-dim);
		transition: transform 0.15s, background 0.15s;
	}
	.switch[aria-checked='true']::before {
		background: var(--accent);
		border-color: var(--accent);
	}
	.switch[aria-checked='true'] span {
		transform: translateX(1.6rem);
		background: #fff;
	}
	.reset {
		margin-top: 0.9rem;
		min-height: var(--tap-min, 44px);
		padding: 0 1.25rem;
		border-radius: 999px;
		background: var(--surface);
		color: var(--text);
		font-weight: 600;
	}
</style>
