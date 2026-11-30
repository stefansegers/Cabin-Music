<script lang="ts">
	// Studio "Nu aan het spelen": the current song in front of its artist — photo, bio, facts — and
	// what plays next. Follows the player: a new artist loads new info, a new song by the same
	// artist only swaps the song.
	import { player, currentTrack, toggle, jumpTo, playTrackRadio } from '$lib/stores/player.svelte';
	import { radioGesture } from '$lib/stores/radio.svelte';
	import { studioPrefs } from '$lib/stores/studioPrefs.svelte';
	import { activeSection } from '$lib/stores/library.svelte';
	import { trackArtist, trackArtistHref } from '$lib/plex/artist';
	import { getMetadata } from '$lib/plex/library';
	import { serverFetch } from '$lib/plex/media';
	import Art from '$lib/components/Art.svelte';
	import Icon from '$lib/components/Icon.svelte';
	import type { Metadata } from '$lib/plex/types';
	import ArtistHero from './ArtistHero.svelte';
	import { getArtistInfo, getArtistInfoByName, formatLabel, type ArtistInfo, type Fact } from './artistInfo';
	import { fmtMs } from './format';

	/* eslint-disable @typescript-eslint/no-explicit-any */

	const track = $derived(currentTrack());
	const artistName = $derived(trackArtist(track));
	let info = $state<ArtistInfo | null>(null);
	let artistKey = $state<string | null>(null);
	let album = $state<any>(null);
	let bioOpen = $state(false);
	let radioBusy = $state(false);

	/** The Plex artist for a name: exact match in the library, also trying the main artist of
	 *  "A feat. B" / "A & B" / "A, B". */
	async function findArtistKey(name: string, sectionId: string, signal: AbortSignal): Promise<string | null> {
		const main = name.split(/\s+(?:feat\.?|ft\.?|featuring|vs\.?|x|&)\s+|\s*[,;]\s*/i)[0]?.trim();
		for (const n of [...new Set([name, main].filter(Boolean))]) {
			const d = await serverFetch<any>(`/library/sections/${sectionId}/all`, {
				query: { type: 8, title: n, 'X-Plex-Container-Start': 0, 'X-Plex-Container-Size': 5 },
				signal
			});
			const hit = (d?.MediaContainer?.Metadata ?? []).find((m: Metadata) => m.title.toLowerCase() === n.toLowerCase());
			if (hit) return hit.ratingKey;
		}
		return null;
	}

	// Artist info: reload only when the artist changes.
	let loadedFor = '';
	$effect(() => {
		const t = track;
		const name = artistName;
		if (!t || !name) {
			info = null;
			return;
		}
		const id = `${name}|${t.librarySectionID ?? ''}`;
		if (id === loadedFor) return;
		loadedFor = id;
		info = null;
		artistKey = null;
		bioOpen = false;
		const ctrl = new AbortController();
		(async () => {
			try {
				let key = trackArtistHref(t) ? (t.grandparentRatingKey ?? null) : null;
				const sec = String(t.librarySectionID ?? activeSection()?.key ?? '');
				if (!key && sec) key = await findArtistKey(name, sec, ctrl.signal).catch(() => null);
				const i = key ? await getArtistInfo(key, ctrl.signal) : await getArtistInfoByName(name, ctrl.signal);
				if (ctrl.signal.aborted) return;
				info = i;
				artistKey = key;
			} catch {
				/* keep the page with just the song */
			}
		})();
		return () => {
			ctrl.abort();
			if (loadedFor === id) loadedFor = '';
		};
	});

	// The album (year, label, format) for the line under the title.
	$effect(() => {
		const k = track?.parentRatingKey;
		album = null;
		if (!k) return;
		const ctrl = new AbortController();
		getMetadata(k, ctrl.signal)
			.then((m) => !ctrl.signal.aborted && (album = m))
			.catch(() => {});
		return () => ctrl.abort();
	});

	const upNext = $derived(player.queue.slice(player.index + 1, player.index + 13).map((t, n) => ({ t, i: player.index + 1 + n })));
	const facts = $derived.by((): Fact[] => {
		const out: Fact[] = [];
		if (info?.country) out.push({ label: 'Herkomst', value: info.country });
		if (info?.genres.length) out.push({ label: 'Genre', value: info.genres.slice(0, 2).join(', ') });
		if (info?.styles.length) out.push({ label: 'Stijl', value: info.styles.slice(0, 2).join(', ') });
		const fmt = formatLabel(album?.Format?.[0]?.tag);
		if (album?.studio) out.push({ label: 'Label', value: album.studio });
		else if (fmt) out.push({ label: 'Release', value: fmt });
		return out.slice(0, 4);
	});
	const showBio = $derived(!!info?.bio && studioPrefs.showBio);
	const albumLine = $derived([album?.year, album?.studio].filter(Boolean).join(' · '));

	async function songRadio() {
		if (!track || radioBusy) return;
		radioBusy = true;
		radioGesture();
		try {
			await playTrackRadio(track);
		} finally {
			radioBusy = false;
		}
	}
	function play() {
		radioGesture();
		toggle();
	}
</script>

{#if !track}
	<div class="empty">
		<h1>Nu aan het spelen</h1>
		<p>Er speelt nog niets. Kies een album, artiest of mix om te beginnen.</p>
	</div>
{:else}
	<article class="np">
		<ArtistHero {info} fallbackSquare={track.parentThumb ?? track.thumb}>
			<div class="cover"><Art thumb={track.parentThumb ?? track.thumb} w={480} /></div>
			<div class="txt">
				<p class="kicker">Nu aan het spelen</p>
				<h1>{track.title}</h1>
				<p class="line">
					{#if artistKey}
						<a href={`/artist/${artistKey}`}>{artistName}</a>
					{:else}
						<span>{artistName}</span>
					{/if}
					{#if track.parentTitle}
						<span class="sep">·</span>
						{#if track.parentRatingKey}
							<a href={`/album/${track.parentRatingKey}`}>{track.parentTitle}</a>
						{:else}
							<span>{track.parentTitle}</span>
						{/if}
					{/if}
				</p>
				{#if albumLine}<p class="sub">{albumLine}</p>{/if}
				<div class="actions">
					<button class="btn fill" onclick={play}>
						<Icon name={player.playing ? 'pause' : 'play'} size={18} />
						{player.playing ? 'Pauze' : 'Afspelen'}
					</button>
					<button class="btn line" onclick={songRadio} disabled={radioBusy}>
						<Icon name="radio" size={18} /> Songradio
					</button>
					{#if artistKey}
						<a class="btn line" href={`/artist/${artistKey}`}><Icon name="artist" size={18} /> Artiestpagina</a>
					{/if}
				</div>
			</div>
		</ArtistHero>

		<div class="cols" class:single={!showBio && !facts.length}>
			<section class="next">
				<h2>Hierna</h2>
				{#if upNext.length}
					<ol>
						{#each upNext as { t, i } (t.ratingKey + ':' + i)}
							<li>
								<button class="row" onclick={() => jumpTo(i)}>
									<span class="cov"><Art thumb={t.parentThumb ?? t.thumb} w={88} /></span>
									<span class="tt">
										<span class="title">{t.title}</span>
										<span class="sub2">{trackArtist(t)}</span>
									</span>
									<span class="dur">{fmtMs(t.duration)}</span>
								</button>
							</li>
						{/each}
					</ol>
				{:else}
					<p class="muted">Niets meer in de wachtrij. Start Songradio om door te blijven spelen.</p>
				{/if}
			</section>

			{#if showBio || facts.length}
				<section class="about">
					<h2>Over {info?.name ?? artistName}</h2>
					{#if showBio}
						<p class="bio" class:open={bioOpen}>{info?.bio}</p>
						{#if (info?.bio.length ?? 0) > 420}
							<button class="more" onclick={() => (bioOpen = !bioOpen)} aria-expanded={bioOpen}>
								{bioOpen ? 'Minder' : 'Lees meer'}
							</button>
						{/if}
					{/if}
					{#if facts.length}
						<dl class="facts">
							{#each facts as f (f.label)}
								<div class="fact"><dt>{f.label}</dt><dd>{f.value}</dd></div>
							{/each}
						</dl>
					{/if}
					{#if info?.sources.length}
						<p class="source">Bron: {info.sources.join(', ')}</p>
					{/if}
				</section>
			{/if}
		</div>
	</article>
{/if}

<style>
	.np {
		padding-bottom: 48px;
	}
	.cover {
		flex: 0 0 auto;
		width: 220px;
		aspect-ratio: 1;
		border-radius: 6px;
		overflow: hidden;
		background: var(--st-ph-1);
		box-shadow: 0 24px 60px rgba(0, 0, 0, 0.5);
	}
	.txt {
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
		font-size: clamp(34px, 5vw, 64px);
		line-height: 1.02;
		letter-spacing: -0.03em;
		overflow-wrap: anywhere;
	}
	.line {
		margin: 0;
		font-size: 18px;
		font-weight: 600;
	}
	.line a {
		color: var(--st-text);
		text-decoration: none;
	}
	.line a:hover {
		text-decoration: underline;
	}
	.sep {
		color: var(--st-text-3);
		margin: 0 6px;
	}
	.sub {
		margin: 4px 0 0;
		color: var(--st-text-2);
		font-size: 14px;
	}
	.actions {
		display: flex;
		flex-wrap: wrap;
		gap: 10px;
		margin-top: 18px;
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
		text-decoration: none;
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
	.btn:disabled {
		opacity: 0.6;
	}

	.cols {
		display: grid;
		grid-template-columns: 3fr 2fr;
		gap: 40px;
		padding: 32px 40px 0;
	}
	.cols.single {
		grid-template-columns: minmax(0, 1fr);
		max-width: 900px;
	}
	h2 {
		font-family: var(--st-font-head);
		font-weight: 700;
		font-size: 22px;
		letter-spacing: -0.02em;
		margin: 0 0 16px;
	}
	ol {
		list-style: none;
		margin: 0;
		padding: 0;
	}
	.row {
		display: grid;
		grid-template-columns: 44px minmax(0, 1fr) 52px;
		align-items: center;
		gap: 14px;
		width: 100%;
		min-height: 56px;
		padding: 6px 10px;
		border-radius: 8px;
		text-align: left;
	}
	.row:hover {
		background: var(--st-surface);
	}
	.cov {
		width: 44px;
		height: 44px;
		border-radius: 4px;
		overflow: hidden;
		background: var(--st-ph-1);
	}
	.tt {
		display: flex;
		flex-direction: column;
		min-width: 0;
	}
	.title,
	.sub2 {
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.title {
		font-weight: 500;
	}
	.sub2 {
		color: var(--st-text-2);
		font-size: 13px;
	}
	.dur {
		color: var(--st-text-3);
		font-size: 13px;
		text-align: right;
		font-variant-numeric: tabular-nums;
	}
	.muted {
		color: var(--st-text-2);
	}
	.bio {
		margin: 0;
		color: var(--st-text-2);
		line-height: 1.65;
		white-space: pre-line;
		display: -webkit-box;
		-webkit-line-clamp: 8;
		line-clamp: 8;
		-webkit-box-orient: vertical;
		overflow: hidden;
	}
	.bio.open {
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
	.facts {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 10px;
		margin: 18px 0 0;
	}
	.fact {
		background: var(--st-surface);
		border: 1px solid var(--st-border-1);
		border-radius: 10px;
		padding: 12px 14px;
		min-width: 0;
	}
	.fact dt {
		color: var(--st-text-3);
		font-size: 12px;
	}
	.fact dd {
		margin: 2px 0 0;
		font-weight: 500;
		overflow-wrap: anywhere;
	}
	.source {
		margin: 14px 0 0;
		color: var(--st-text-3);
		font-size: 12px;
	}
	.empty {
		padding: 60px 40px;
		color: var(--st-text-2);
	}
	.empty h1 {
		color: var(--st-text);
	}
	@media (max-width: 1099px) {
		.cols {
			grid-template-columns: minmax(0, 1fr);
		}
	}
	@media (max-width: 699px) {
		.cover {
			width: 160px;
		}
		.cols {
			padding: 24px 20px 0;
		}
	}
</style>
