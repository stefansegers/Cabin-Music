<script lang="ts">
	// Studio album page: big cover, title, artist, year, label, styles, review/summary and the
	// track list — each track with its own artist (compilations otherwise show "Various Artists").
	import { page } from '$app/state';
	import { getMetadata, getChildren } from '$lib/plex/library';
	import { player, playList } from '$lib/stores/player.svelte';
	import { radioGesture } from '$lib/stores/radio.svelte';
	import { trackArtist, trackArtistHref } from '$lib/plex/artist';
	import Art from '$lib/components/Art.svelte';
	import Icon from '$lib/components/Icon.svelte';
	import PinButton from '$lib/components/PinButton.svelte';
	import { pinId } from '$lib/stores/pins.svelte';
	import { activeSection } from '$lib/stores/library.svelte';
	import type { Metadata } from '$lib/plex/types';
	import { formatLabel } from './artistInfo';
	import { fmtMs, plural } from './format';

	/* eslint-disable @typescript-eslint/no-explicit-any */

	const key = $derived(page.params.key ?? '');
	let album = $state<any>(null);
	let tracks = $state<Metadata[]>([]);
	let loading = $state(true);
	let error = $state<string | null>(null);
	let reviewOpen = $state(false);

	$effect(() => {
		const k = key;
		if (!k) return;
		const ctrl = new AbortController();
		void load(k, ctrl.signal);
		return () => ctrl.abort();
	});

	async function load(k: string, signal: AbortSignal) {
		loading = true;
		error = null;
		album = null;
		tracks = [];
		reviewOpen = false;
		try {
			const [m, ch] = await Promise.all([
				getMetadata(k, signal),
				// No sort: Plex's default order is disc, then track.
				getChildren(k, { size: 400 }, signal)
			]);
			if (signal.aborted) return;
			album = m;
			tracks = ch.items;
		} catch (e) {
			if (!signal.aborted) error = e instanceof Error ? e.message : String(e);
		} finally {
			if (!signal.aborted) loading = false;
		}
	}

	const tagList = (v: any): string[] => (Array.isArray(v) ? v.map((t: any) => t?.tag).filter(Boolean) : []);
	const format = $derived(formatLabel(tagList(album?.Format)[0]));
	const styles = $derived([...tagList(album?.Genre).slice(0, 1), ...tagList(album?.Style)].slice(0, 4));
	const totalMs = $derived(tracks.reduce((n, t) => n + (t.duration ?? 0), 0));
	const discs = $derived.by(() => {
		const map = new Map<number, { t: Metadata; i: number }[]>();
		tracks.forEach((t, i) => {
			const d = t.parentIndex ?? 1;
			(map.get(d) ?? map.set(d, []).get(d)!).push({ t, i });
		});
		return [...map.entries()];
	});
	// Show a track-artist column only when tracks differ from the album artist (compilations, feats).
	const mixedArtists = $derived(tracks.some((t) => trackArtist(t) !== (album?.parentTitle ?? '')));
	const nowKey = $derived(player.queue[player.index]?.ratingKey);
	const sid = $derived(String(album?.librarySectionID ?? activeSection()?.key ?? ''));
	const minutes = $derived(Math.round(totalMs / 60000));

	function play(i = 0, shuffle = false) {
		if (!tracks.length) return;
		radioGesture();
		playList(tracks, i, { shuffle });
	}
</script>

{#if loading}
	<div class="center"><div class="spinner" aria-label="Laden"></div></div>
{:else if error}
	<p class="err">{error}</p>
{:else if album}
	<article class="album">
		<header class="head">
			<div class="cover"><Art thumb={album.thumb} w={640} /></div>
			<div class="info">
				<p class="kicker">{format || 'Album'}</p>
				<h1>{album.title || "Zonder titel"}</h1>
				{#if album.parentRatingKey}
					<a class="by" href={`/artist/${album.parentRatingKey}`}>{album.parentTitle}</a>
				{:else if album.parentTitle}
					<span class="by">{album.parentTitle}</span>
				{/if}
				<p class="meta">
					{[album.year, album.studio, tracks.length ? plural(tracks.length, 'nummer', 'nummers') : '', minutes ? `${minutes} min` : '']
						.filter(Boolean)
						.join(' · ')}
				</p>
				{#if styles.length}
					<ul class="tags">
						{#each styles as s (s)}<li>{s}</li>{/each}
					</ul>
				{/if}
				<div class="actions">
					<button class="btn fill" onclick={() => play(0, false)}><Icon name="play" size={18} /> Afspelen</button>
					<button class="btn line" onclick={() => play(0, true)}><Icon name="shuffle" size={18} /> Shuffle</button>
					{#if album.ratingKey && sid}
						<span class="pin">
							<PinButton
								pin={{
									id: pinId('album', sid, album.ratingKey),
									kind: 'album',
									key: album.ratingKey,
									sectionId: sid,
									title: album.title,
									subtitle: album.parentTitle,
									thumb: album.thumb
								}}
							/>
						</span>
					{/if}
				</div>
			</div>
		</header>

		{#if album.summary}
			<section class="review">
				<h2>Over dit album</h2>
				<p class:open={reviewOpen}>{album.summary}</p>
				{#if album.summary.length > 420}
					<button class="more" onclick={() => (reviewOpen = !reviewOpen)} aria-expanded={reviewOpen}>
						{reviewOpen ? 'Minder' : 'Lees meer'}
					</button>
				{/if}
			</section>
		{/if}

		<section class="tracks">
			{#each discs as [disc, rows] (disc)}
				{#if discs.length > 1}<h3 class="disc">Disc {disc}</h3>{/if}
				<ol>
					{#each rows as { t, i } (t.ratingKey)}
						{@const href = trackArtistHref(t)}
						<li class="row" class:now={nowKey === t.ratingKey} class:mixed={mixedArtists}>
							<button class="hit" onclick={() => play(i)} aria-label={`Speel ${t.title}`}></button>
							<span class="n">{t.index ?? i + 1}</span>
							<span class="title">{t.title}</span>
							{#if mixedArtists}
								{#if href}
									<a class="artist" {href}>{trackArtist(t)}</a>
								{:else}
									<span class="artist">{trackArtist(t)}</span>
								{/if}
							{/if}
							<span class="dur">{fmtMs(t.duration)}</span>
						</li>
					{/each}
				</ol>
			{/each}
		</section>
	</article>
{/if}

<style>
	.album {
		padding: 40px 40px 48px;
		display: flex;
		flex-direction: column;
		gap: 40px;
	}
	.head {
		display: flex;
		gap: 36px;
		align-items: flex-end;
	}
	.cover {
		flex: 0 0 auto;
		width: 300px;
		aspect-ratio: 1;
		border-radius: 6px;
		overflow: hidden;
		background: var(--st-ph-1);
		box-shadow: 0 20px 50px rgba(0, 0, 0, 0.45);
	}
	.info {
		min-width: 0;
	}
	.kicker {
		margin: 0;
		color: var(--accent);
		font-size: 12px;
		font-weight: 600;
		letter-spacing: 0.16em;
		text-transform: uppercase;
	}
	h1 {
		margin: 6px 0 8px;
		font-family: var(--st-font-head);
		font-weight: 700;
		font-size: clamp(32px, 4.5vw, 56px);
		line-height: 1.05;
		letter-spacing: -0.03em;
		overflow-wrap: anywhere;
	}
	.by {
		font-size: 18px;
		font-weight: 600;
		color: var(--st-text);
		text-decoration: none;
	}
	a.by:hover {
		text-decoration: underline;
	}
	.meta {
		margin: 6px 0 12px;
		color: var(--st-text-2);
		font-size: 14px;
	}
	.tags {
		list-style: none;
		margin: 0 0 18px;
		padding: 0;
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
	}
	.tags li {
		padding: 4px 10px;
		border-radius: 999px;
		border: 1px solid var(--st-border-2);
		color: var(--st-text-2);
		font-size: 12px;
	}
	.actions {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 10px;
	}
	.btn {
		display: inline-flex;
		align-items: center;
		gap: 8px;
		height: 46px;
		padding: 0 22px;
		border-radius: 999px;
		font-weight: 600;
		font-size: 15px;
	}
	.btn.fill {
		background: var(--accent);
		color: var(--st-on-accent);
	}
	.btn.line {
		border: 1px solid var(--st-border-3);
		color: var(--st-text);
	}
	.btn.line:hover {
		background: var(--st-surface-2);
	}
	.pin {
		display: inline-flex;
	}

	h2 {
		font-family: var(--st-font-head);
		font-weight: 700;
		font-size: 22px;
		letter-spacing: -0.02em;
		margin: 0 0 12px;
	}
	.review {
		max-width: 820px;
	}
	.review p {
		margin: 0;
		color: var(--st-text-2);
		line-height: 1.65;
		white-space: pre-line;
		display: -webkit-box;
		-webkit-line-clamp: 5;
		line-clamp: 5;
		-webkit-box-orient: vertical;
		overflow: hidden;
	}
	.review p.open {
		display: block;
	}
	.more {
		margin-top: 6px;
		min-height: 44px;
		padding: 0;
		font-weight: 600;
		text-decoration: underline;
		text-underline-offset: 3px;
	}

	.disc {
		margin: 24px 0 8px;
		color: var(--st-text-2);
		font-size: 13px;
		font-weight: 600;
		letter-spacing: 0.08em;
		text-transform: uppercase;
	}
	.tracks ol {
		list-style: none;
		margin: 0;
		padding: 0;
		border-top: 1px solid var(--st-border-1);
	}
	.row {
		position: relative;
		display: grid;
		grid-template-columns: 36px minmax(0, 1fr) 56px;
		align-items: center;
		gap: 16px;
		min-height: 48px;
		padding: 0 12px;
		border-bottom: 1px solid var(--st-border-1);
	}
	.row.mixed {
		grid-template-columns: 36px minmax(0, 3fr) minmax(0, 2fr) 56px;
	}
	.row:hover {
		background: var(--st-surface);
	}
	/* The whole row plays; the artist link sits above it. */
	.hit {
		position: absolute;
		inset: 0;
		border-radius: 0;
	}
	.artist {
		position: relative;
		color: var(--st-text-2);
		text-decoration: none;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
		font-size: 14px;
	}
	a.artist:hover {
		color: var(--st-text);
		text-decoration: underline;
	}
	.n,
	.dur {
		color: var(--st-text-3);
		font-size: 13px;
		font-variant-numeric: tabular-nums;
		pointer-events: none;
	}
	.dur {
		text-align: right;
	}
	.title {
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
		pointer-events: none;
	}
	.row.now .title,
	.row.now .n {
		color: var(--accent);
	}

	.center {
		display: grid;
		place-items: center;
		min-height: 60vh;
	}
	.spinner {
		width: 40px;
		height: 40px;
		border-radius: 50%;
		border: 3px solid var(--st-border-2);
		border-top-color: var(--accent);
		animation: spin 0.9s linear infinite;
	}
	@keyframes spin {
		to {
			transform: rotate(360deg);
		}
	}
	.err {
		padding: 40px;
		color: var(--st-text-2);
	}

	@media (max-width: 799px) {
		.album {
			padding: 24px 20px 40px;
		}
		.head {
			flex-direction: column;
			align-items: flex-start;
			gap: 20px;
		}
		.cover {
			width: min(260px, 70vw);
		}
		.row.mixed {
			grid-template-columns: 28px minmax(0, 1fr) 48px;
		}
		.row.mixed .artist {
			display: none;
		}
	}
</style>
