<script lang="ts">
	// Tracks: every track of the chosen library, A–Z, loaded page by page while you scroll, with the
	// same filter as Artists and Albums (title contains). Tapping a track plays from there through
	// the tracks loaded so far.
	import { untrack } from 'svelte';
	import { activeSection } from '$lib/stores/library.svelte';
	import { getAll, TYPE } from '$lib/plex/library';
	import TrackList from '$lib/components/TrackList.svelte';
	import ListFilter from '$lib/components/ListFilter.svelte';
	import { listFilter } from '$lib/stores/listFilter.svelte';
	import type { Metadata } from '$lib/plex/types';

	const PAGE = 200;
	const section = $derived(activeSection());

	let tracks = $state<Metadata[]>([]);
	let total = $state<number | null>(null);
	let estimated = $state(false);
	let loading = $state(false);
	let error = $state<string | null>(null);
	let sentinel: HTMLDivElement | undefined = $state();
	let gen = 0;
	const done = $derived(total !== null && tracks.length >= total);

	async function loadMore() {
		const s = section;
		if (!s || loading || done) return;
		const my = gen;
		loading = true;
		error = null;
		try {
			const res = await getAll(s.key, {
				type: TYPE.track,
				start: tracks.length,
				size: PAGE,
				sort: 'titleSort:asc',
				title: listFilter.tracks
			});
			if (my !== gen) return; // the filter or library changed meanwhile
			total = res.items.length ? res.totalSize : tracks.length;
			estimated = !!res.estimated && !!res.items.length;
			tracks = [...tracks, ...res.items];
		} catch (e) {
			if (my === gen) error = e instanceof Error ? e.message : String(e);
		} finally {
			if (my === gen) loading = false;
		}
	}

	// New library or filter: start over.
	$effect(() => {
		void section?.key;
		void listFilter.tracks;
		untrack(() => {
			gen++;
			tracks = [];
			total = null;
			loading = false;
			void loadMore();
		});
	});

	// Load the next page when the sentinel comes near the screen.
	$effect(() => {
		const el = sentinel;
		if (!el) return;
		const io = new IntersectionObserver((es) => es.some((e) => e.isIntersecting) && void untrack(loadMore), {
			rootMargin: '1200px'
		});
		io.observe(el);
		return () => io.disconnect();
	});
	// Re-check after each page: a sentinel still on screen doesn't fire again by itself.
	$effect(() => {
		void tracks.length;
		const el = sentinel;
		untrack(() => {
			if (!loading && !done && el && el.getBoundingClientRect().top < innerHeight + 1200) void loadMore();
		});
	});
</script>

<section class="page">
	<h1>Tracks</h1>
	<ListFilter bind:value={listFilter.tracks} placeholder="Filter" />
	{#if total !== null}
		<p class="count">
			{estimated ? `${tracks.length.toLocaleString('nl-NL')}+` : total.toLocaleString('nl-NL')}
			{total === 1 ? 'track' : 'tracks'}
		</p>
	{/if}
	<TrackList {tracks} showArtist ordinal />
	{#if error}<p class="err">{error} <button class="retry" onclick={loadMore}>Retry</button></p>{/if}
	{#if !done}
		<div class="sentinel" bind:this={sentinel} aria-hidden="true">
			{#if loading}<div class="spinner"></div>{/if}
		</div>
	{/if}
	{#if total === 0}<p class="dim">Niets gevonden.</p>{/if}
</section>

<style>
	.count {
		margin: -0.5rem 0 0.75rem;
		color: var(--text-dim);
		font-size: 0.9rem;
	}
	.sentinel {
		display: grid;
		place-items: center;
		min-height: 4rem;
	}
	.spinner {
		width: 2rem;
		height: 2rem;
		border-radius: 50%;
		border: 0.1875rem solid var(--surface);
		border-top-color: var(--accent);
		animation: spin 0.9s linear infinite;
	}
	.err {
		color: var(--accent);
	}
	.retry {
		margin-left: 0.75rem;
		padding: 0.3rem 0.9rem;
		border-radius: 999px;
		background: var(--surface);
		color: var(--text);
	}
	@keyframes spin {
		to {
			transform: rotate(360deg);
		}
	}
</style>
