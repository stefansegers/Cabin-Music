<script lang="ts">
	// Studio look: sidebar · scrolling content · sticky player bar. Loaded on demand from the root
	// layout; its fonts register only here (see fonts.ts).
	// studio.css only styles under <html data-look="studio">: harmless if SvelteKit preloads it.
	import './studio.css';
	import { loadStudioFonts } from './fonts';
	import { onMount, tick } from 'svelte';
	import { afterNavigate, beforeNavigate } from '$app/navigation';
	import { restore } from '$lib/stores/player.svelte';
	import { preloadKeyTags } from '$lib/plex/keytags.svelte';
	import { session } from '$lib/stores/session.svelte';
	import Sidebar from './Sidebar.svelte';
	import PlayerBar from './PlayerBar.svelte';

	let { children } = $props();

	// Same boot work as the Tesla AppShell (shared player + key tags).
	loadStudioFonts();
	onMount(() => restore());
	$effect(() => {
		if (session.active?.machineId) preloadKeyTags();
	});

	// The page scrolls inside <main>: new pages open at the top, Back returns to where you were.
	let main: HTMLElement | undefined = $state();
	const scrollAt = new Map<string, number>();
	beforeNavigate(({ from }) => {
		if (from && main) scrollAt.set(from.url.href, main.scrollTop);
	});
	afterNavigate(async ({ to, type }) => {
		if (!main || type === 'enter') return;
		const y = type === 'popstate' ? (scrollAt.get(to?.url.href ?? '') ?? 0) : 0;
		await tick();
		main.scrollTop = y;
	});
</script>

<div class="studio">
	<Sidebar />
	<main class="content" bind:this={main}>
		{@render children()}
	</main>
	<PlayerBar />
</div>

<style>
	.studio {
		display: grid;
		grid-template-columns: 240px minmax(0, 1fr);
		grid-template-rows: minmax(0, 1fr) auto;
		height: 100dvh;
		background: var(--st-bg);
		color: var(--st-text);
		font-family: var(--st-font);
	}
	.content {
		grid-column: 2;
		grid-row: 1;
		overflow-y: auto;
		overscroll-behavior: contain;
		min-width: 0;
		/* Lets a page size itself to the visible area (100cqh), e.g. Now Playing. */
		container-type: size;
	}
	@media (max-width: 899px) {
		.studio {
			grid-template-columns: minmax(0, 1fr);
			grid-template-rows: auto minmax(0, 1fr) auto;
		}
		.content {
			grid-column: 1;
			grid-row: 2;
		}
	}
</style>
