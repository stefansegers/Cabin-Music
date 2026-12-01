<script lang="ts">
	// Filter field above the long lists (Artists, Albums, Tracks): narrows the list to titles that
	// contain the text (Plex filters server-side). Debounced; Esc or × clears. The general search
	// (/search) stays the place to look across everything.
	import Icon from './Icon.svelte';

	let { value = $bindable(''), placeholder = 'Filter' }: { value?: string; placeholder?: string } = $props();

	let text = $state(value);
	let timer: ReturnType<typeof setTimeout> | undefined;
	function set(v: string, now = false) {
		text = v;
		clearTimeout(timer);
		if (now) value = v.trim();
		else timer = setTimeout(() => (value = v.trim()), 300);
	}
</script>

<div class="filter" role="search">
	<Icon name="search" size={18} />
	<input
		type="search"
		{placeholder}
		aria-label={placeholder}
		value={text}
		autocomplete="off"
		autocapitalize="off"
		spellcheck="false"
		oninput={(e) => set(e.currentTarget.value)}
		onkeydown={(e) => {
			if (e.key === 'Enter') set(text, true);
			if (e.key === 'Escape' && text) {
				e.stopPropagation();
				set('', true);
			}
		}}
	/>
	{#if text}
		<button class="clear" onclick={() => set('', true)} aria-label="Filter wissen"><Icon name="x" size={18} /></button>
	{/if}
</div>

<style>
	.filter {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		max-width: 26rem;
		min-height: var(--tap-min, 44px);
		margin: 0 0 1.25rem;
		padding: 0 0.25rem 0 0.9rem;
		border-radius: 999px;
		background: var(--surface);
		border: 1px solid var(--border);
		color: var(--text-dim);
	}
	.filter:focus-within {
		border-color: var(--accent);
	}
	input {
		flex: 1 1 auto;
		min-width: 0;
		height: 100%;
		min-height: var(--tap-min, 44px);
		border: 0;
		outline: 0;
		background: none;
		color: var(--text);
		font: inherit;
	}
	input::-webkit-search-cancel-button {
		display: none;
	}
	.clear {
		display: grid;
		place-items: center;
		width: var(--tap-min, 44px);
		height: var(--tap-min, 44px);
		border-radius: 999px;
		color: var(--text-dim);
	}
</style>
