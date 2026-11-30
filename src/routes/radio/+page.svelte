<script lang="ts">
	// Radio: the endless stations in one place (Daily Mixes, decades) plus the Radio-modus sound.
	// Linked from the Studio sidebar; the Tesla look keeps these on Home.
	import { goto } from '$app/navigation';
	import { activeSection } from '$lib/stores/library.svelte';
	import { playList } from '$lib/stores/player.svelte';
	import { logEvent } from '$lib/stores/debug.svelte';
	import { decadeOpts, buildDecades, cachedDecades, decadeTracks, type Decade } from '$lib/plex/decades.svelte';
	import { buildDailyMixes, cachedDailyMixes, dailyMixTracks, type DailyMix } from '$lib/plex/dailyMixes';
	import DailyMixCard from '$lib/components/DailyMixCard.svelte';
	import DecadeCard from '$lib/components/DecadeCard.svelte';
	import RadioModePills from '$lib/studio/RadioModePills.svelte';

	let mixes = $state<DailyMix[]>([]);
	let decades = $state<Decade[]>([]);
	const shownDecades = $derived(decades.filter((d) => !decadeOpts.hidden.includes(d.start)));

	$effect(() => {
		const sec = activeSection();
		if (!sec) return;
		mixes = cachedDailyMixes(sec.key) ?? [];
		decades = cachedDecades(sec.key) ?? [];
		const ctrl = new AbortController();
		buildDailyMixes(sec.key, ctrl.signal)
			.then((m) => !ctrl.signal.aborted && (mixes = m))
			.catch((e) => logEvent(`daily mixes failed: ${(e as Error)?.message ?? e}`));
		buildDecades(sec.key, ctrl.signal)
			.then((d) => !ctrl.signal.aborted && (decades = d))
			.catch((e) => logEvent(`decades failed: ${(e as Error)?.message ?? e}`));
		return () => ctrl.abort();
	});

	async function playMix(m: DailyMix) {
		const tracks = await dailyMixTracks(m).catch(() => []);
		if (tracks.length) playList(tracks, 0, { shuffle: false });
	}
	async function playDecade(d: Decade) {
		const tracks = await decadeTracks(d, 30).catch(() => []);
		if (tracks.length) playList(tracks, 0, { shuffle: false, feed: () => decadeTracks(d, 30) });
	}
</script>

<section class="page radio">
	<h1>Radio</h1>

	<div class="mode">
		<h2>Radio-modus</h2>
		<p class="dim">Gelijkmatig, vol geluid zoals een radiozender.</p>
		<RadioModePills />
	</div>

	{#if mixes.length}
		<h2>Daily Mixes</h2>
		<div class="row">
			{#each mixes as m (m.id)}
				<div class="slot" style="width: 200px">
					<DailyMixCard
						mix={m}
						size={200}
						onPlay={() => playMix(m)}
						onOpen={() => goto(`/dailymix?${new URLSearchParams({ id: m.id })}`)}
					/>
				</div>
			{/each}
		</div>
	{/if}

	{#if shownDecades.length}
		<h2>Decennia</h2>
		<div class="row">
			{#each shownDecades as d (d.id)}
				<div class="slot" style="width: 168px">
					<DecadeCard
						decade={d}
						size={168}
						onPlay={() => playDecade(d)}
						onOpen={() => goto(`/decade?${new URLSearchParams({ id: d.id })}`)}
					/>
				</div>
			{/each}
		</div>
	{/if}
</section>

<style>
	h2 {
		margin: 32px 0 12px;
		font-size: 22px;
		font-weight: 700;
		letter-spacing: -0.02em;
		font-family: var(--st-font-head, inherit);
	}
	.mode h2 {
		margin-top: 0;
	}
	.mode p {
		margin: 0 0 12px;
	}
	.row {
		display: flex;
		flex-wrap: wrap;
		gap: 20px;
	}
	.slot {
		flex: 0 0 auto;
	}
</style>
