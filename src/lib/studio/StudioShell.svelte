<script lang="ts">
	// Studio look: sidebar · scrolling content · sticky player bar. Loaded on demand from the root
	// layout; its fonts register only here (see fonts.ts).
	// studio.css only styles under <html data-look="studio">: harmless if SvelteKit preloads it.
	import './studio.css';
	import { loadStudioFonts } from './fonts';
	import { onMount, tick } from 'svelte';
	import { afterNavigate, beforeNavigate } from '$app/navigation';
	import { page } from '$app/state';
	import { restore } from '$lib/stores/player.svelte';
	import { preloadKeyTags } from '$lib/plex/keytags.svelte';
	import { session } from '$lib/stores/session.svelte';
	import Sidebar from './Sidebar.svelte';
	import Icon from '$lib/components/Icon.svelte';
	import PlayerBar from './PlayerBar.svelte';

	let { children } = $props();
	const immersive = $derived(page.url.pathname === '/nu');
	let drawerOpen = $state(false);
	afterNavigate(() => (drawerOpen = false));
	/** Esc closes the menu first (before Now Playing itself reacts to Esc). */
	function onKeyCapture(e: KeyboardEvent) {
		if (e.key === 'Escape' && drawerOpen) {
			drawerOpen = false;
			e.preventDefault();
		}
	}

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

<svelte:window onkeydowncapture={onKeyCapture} />

<!-- Now Playing (/nu) is immersive: no sidebar, no player bar — it has its own controls. A tab on
     the left edge slides the menu in over it. -->
{#if immersive}
	{#if drawerOpen}
		<button class="scrim" aria-label="Menu sluiten" onclick={() => (drawerOpen = false)}></button>
		<div class="drawer" id="studio-drawer"><Sidebar /></div>
	{:else}
		<button class="peek" aria-label="Menu tonen" aria-controls="studio-drawer" aria-expanded="false" onclick={() => (drawerOpen = true)}>
			<Icon name="chevron-right" size={22} />
		</button>
	{/if}
{/if}
<div class="studio" class:immersive>
	{#if !immersive}<Sidebar />{/if}
	<main class="content" bind:this={main}>
		{@render children()}
	</main>
	{#if !immersive}<PlayerBar />{/if}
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
	.studio.immersive {
		grid-template-columns: minmax(0, 1fr);
		grid-template-rows: minmax(0, 1fr);
	}
	.studio.immersive .content {
		grid-column: 1;
		grid-row: 1;
	}
	.peek {
		position: fixed;
		left: 0;
		top: 50%;
		z-index: 20;
		width: 32px;
		height: 72px;
		margin-top: -36px;
		display: grid;
		place-items: center;
		border-radius: 0 12px 12px 0;
		color: var(--st-text);
		background: rgba(11, 12, 15, 0.55);
		-webkit-backdrop-filter: blur(12px);
		backdrop-filter: blur(12px);
		border: 1px solid rgba(255, 255, 255, 0.08);
		border-left: 0;
		transition: width 0.15s, background 0.15s;
	}
	.peek:hover {
		width: 40px;
		background: rgba(11, 12, 15, 0.8);
	}
	.scrim {
		position: fixed;
		inset: 0;
		z-index: 30;
		background: rgba(0, 0, 0, 0.35);
	}
	.drawer {
		position: fixed;
		top: 0;
		left: 0;
		bottom: 0;
		z-index: 31;
		width: 240px;
		display: flex;
		box-shadow: 12px 0 40px rgba(0, 0, 0, 0.5);
		animation: slide 0.18s ease-out;
	}
	.drawer :global(.side) {
		flex: 1 1 auto;
		/* In the drawer it stays a column, also on narrow screens. */
		flex-direction: column !important;
		align-items: stretch !important;
	}
	@keyframes slide {
		from {
			transform: translateX(-100%);
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.drawer {
			animation: none;
		}
	}
	@media (max-width: 899px) {
		.studio:not(.immersive) {
			grid-template-columns: minmax(0, 1fr);
			grid-template-rows: auto minmax(0, 1fr) auto;
		}
		.studio:not(.immersive) .content {
			grid-column: 1;
			grid-row: 2;
		}
	}
</style>
