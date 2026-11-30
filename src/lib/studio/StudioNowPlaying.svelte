<script lang="ts">
	// Studio "Nu aan het spelen": the current song in front of its artist — photo, bio, facts — and
	// what plays next. Follows the player: a new artist loads new info, a new song by the same
	// artist only swaps the song.
	import { player, currentTrack, toggle, next, prev, seek, jumpTo, playTrackRadio } from '$lib/stores/player.svelte';
	import { goto, afterNavigate } from '$app/navigation';
	import Seekbar from '$lib/components/Seekbar.svelte';
	import { radioGesture } from '$lib/stores/radio.svelte';
	import { studioPrefs, setInfo } from '$lib/stores/studioPrefs.svelte';
	import { activeSection } from '$lib/stores/library.svelte';
	import { trackArtist, trackArtistHref } from '$lib/plex/artist';
	import { getMetadata } from '$lib/plex/library';
	import { serverFetch } from '$lib/plex/media';
	import Art from '$lib/components/Art.svelte';
	import Icon from '$lib/components/Icon.svelte';
	import type { Metadata } from '$lib/plex/types';
	import ArtistHero from './ArtistHero.svelte';
	import Sources from './Sources.svelte';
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

	const upNext = $derived(player.queue.slice(player.index + 1, player.index + 41).map((t, n) => ({ t, i: player.index + 1 + n })));
	const coverThumb = $derived(track?.parentThumb ?? track?.thumb ?? null);
	const queueLeft = $derived(Math.max(0, player.queue.length - player.index - 1));
	// The panel shows the next few songs so the photo stays visible; "Alle tonen" opens it up.
	const QUEUE_PEEK = 3;
	let queueAll = $state(false);
	const queueShown = $derived(queueAll ? upNext : upNext.slice(0, QUEUE_PEEK));
	const facts = $derived.by((): Fact[] => {
		const out: Fact[] = [];
		if (info?.country) out.push({ label: 'Herkomst', value: info.country });
		if (info?.realname && info.realname !== info.name) out.push({ label: 'Echte naam', value: info.realname });
		if (info?.members.length) out.push({ label: 'Leden', value: info.members.slice(0, 4).join(', ') });
		else if (info?.aliases.length) out.push({ label: 'Ook bekend als', value: info.aliases.slice(0, 3).join(', ') });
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
	/** Back to where you came from (artist, album, …); Home when this page was opened directly. */
	let cameFromApp = false;
	afterNavigate(({ from }) => {
		cameFromApp = !!from;
	});
	function close() {
		if (cameFromApp) history.back();
		else void goto('/');
	}
	function onKey(e: KeyboardEvent) {
		if (e.key === 'Escape' && !e.defaultPrevented) close();
	}

	function play() {
		radioGesture();
		toggle();
	}
</script>

<svelte:window onkeydown={onKey} />

{#if !track}
	<div class="empty">
		<button class="close static" onclick={close} aria-label="Sluiten (Esc)"><Icon name="x" size={22} /></button>
		<h1>Nu aan het spelen</h1>
		<p>Er speelt nog niets. Kies een album, artiest of mix om te beginnen.</p>
	</div>
{:else}
	<article class="np">
		<div class="stage">
			<button class="close" onclick={close} aria-label="Sluiten (Esc)" title="Sluiten (Esc)">
				<Icon name="x" size={22} />
			</button>
			<ArtistHero {info} fill fallbackSquare={coverThumb}>
				<!-- Title across the full width; below it one row: cover · details + controls · up next. -->
				<div class="np-grid" class:nocover={!coverThumb}>
					<div class="head">
						<p class="kicker">Nu aan het spelen</p>
						<h1>{track.title}</h1>
					</div>
					{#if coverThumb}
						<div class="cover"><Art thumb={coverThumb} w={480} /></div>
					{/if}
					<div class="meta">
						{#if track.parentTitle}
							<p class="line">
								<span class="lead">Van</span>
								{#if track.parentRatingKey}
									<a href={`/album/${track.parentRatingKey}`}>{track.parentTitle}</a>
								{:else}
									<span>{track.parentTitle}</span>
								{/if}
							</p>
						{/if}
						<p class="line">
							<span class="lead">Uitgevoerd door</span>
							{#if artistKey}
								<a href={`/artist/${artistKey}`}>{artistName}</a>
							{:else}
								<span>{artistName}</span>
							{/if}
						</p>
						{#if albumLine}<p class="sub">{albumLine}</p>{/if}
						<div class="transport">
							<button class="ctl" onclick={prev} aria-label="Vorige"><Icon name="prev" size={22} /></button>
							<button class="playbtn" onclick={play} aria-label={player.playing ? 'Pauze' : 'Afspelen'}>
								<Icon name={player.playing ? 'pause' : 'play'} size={26} />
							</button>
							<button class="ctl" onclick={() => next()} aria-label="Volgende"><Icon name="next" size={22} /></button>
							<span class="gap"></span>
							<button class="btn line" onclick={songRadio} disabled={radioBusy}>
								<Icon name="radio" size={18} /> Songradio
							</button>
							{#if artistKey}
								<a class="btn line" href={`/artist/${artistKey}`}><Icon name="artist" size={18} /> Artiest</a>
							{/if}
							{#if !studioPrefs.showQueue}
								<button class="btn line" aria-pressed="false" onclick={() => setInfo('showQueue', true)}>
									<Icon name="queue" size={18} /> Wachtrij
								</button>
							{/if}
						</div>
						<div class="seek">
							<Seekbar current={player.currentTime} duration={player.duration} onseek={seek} />
						</div>
					</div>
					{#if studioPrefs.showQueue}
						<aside class="queue" class:all={queueAll} aria-label="Wachtrij">
							<header class="qhead">
								<h2>Hierna</h2>
								{#if upNext.length > QUEUE_PEEK}
									<button class="count more" onclick={() => (queueAll = !queueAll)} aria-expanded={queueAll}>
										{queueAll ? 'Minder' : `Alle ${queueLeft}`}
									</button>
								{:else}
									<span class="count">{queueLeft ? `${queueLeft} nummer${queueLeft === 1 ? '' : 's'}` : ''}</span>
								{/if}
								<button class="qclose" onclick={() => setInfo('showQueue', false)} aria-label="Wachtrij sluiten">
									<Icon name="x" size={18} />
								</button>
							</header>
							{#if upNext.length}
								<ol>
									{#each queueShown as { t, i } (t.ratingKey + ':' + i)}
										<li>
											<button class="row" onclick={() => jumpTo(i)}>
												<span class="cov"><Art thumb={t.parentThumb ?? t.thumb} w={72} /></span>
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
						</aside>
					{/if}
				</div>
			</ArtistHero>
		</div>

		{#if showBio || facts.length}
			<section class="about">
				<h2>Over {info?.name ?? artistName}</h2>
				<div class="about-cols">
					{#if showBio}
						<div>
							<p class="bio" class:open={bioOpen}>{info?.bio}</p>
							{#if (info?.bio.length ?? 0) > 420}
								<button class="more" onclick={() => (bioOpen = !bioOpen)} aria-expanded={bioOpen}>
									{bioOpen ? 'Minder' : 'Lees meer'}
								</button>
							{/if}
						</div>
					{/if}
					{#if facts.length}
						<dl class="facts">
							{#each facts as f (f.label)}
								<div class="fact"><dt>{f.label}</dt><dd>{f.value}</dd></div>
							{/each}
						</dl>
					{/if}
				</div>
				{#if info?.sources.length}
					<p class="source"><Sources list={info.sources} links={info.links} /></p>
				{/if}
			</section>
		{/if}
	</article>
{/if}

<style>
	.np {
		padding-bottom: 48px;
	}
	/* The stage fills the visible content area (main is a size container, see StudioShell). */
	.stage {
		position: relative;
		height: calc(100dvh - 82px);
		height: 100cqh;
	}
	.np-grid {
		position: relative;
		flex: 1 1 auto;
		align-self: stretch;
		width: 100%;
		min-width: 0;
		display: grid;
		grid-template-columns: auto minmax(0, 1fr) auto;
		grid-template-areas:
			'head head head'
			'cover meta queue';
		align-items: end;
		column-gap: 28px;
		row-gap: 20px;
	}
	.np-grid.nocover {
		grid-template-columns: minmax(0, 1fr) auto;
		grid-template-areas:
			'head head'
			'meta queue';
	}
	.head {
		grid-area: head;
		min-width: 0;
	}
	.meta {
		grid-area: meta;
		min-width: 0;
	}
	.cover {
		grid-area: cover;
		width: 208px;
		aspect-ratio: 1;
		border-radius: 6px;
		overflow: hidden;
		background: var(--st-ph-1);
		box-shadow: 0 24px 60px rgba(0, 0, 0, 0.55);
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
		margin: 6px 0 0;
		max-width: 22ch;
		font-family: var(--st-font-head);
		font-weight: 700;
		font-size: clamp(34px, 4.6vw, 68px);
		line-height: 1.02;
		letter-spacing: -0.03em;
		overflow-wrap: anywhere;
		text-shadow: 0 2px 24px rgba(0, 0, 0, 0.4);
	}
	.line {
		margin: 0 0 2px;
		font-size: 17px;
		font-weight: 600;
	}
	.lead {
		color: var(--st-text-2);
		font-weight: 400;
		margin-right: 4px;
	}
	.line a {
		color: var(--st-text);
		text-decoration: none;
	}
	.line a:hover {
		text-decoration: underline;
	}
	.sub {
		margin: 6px 0 0;
		color: var(--st-text-2);
		font-size: 14px;
	}
	.transport {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 8px;
		margin-top: 18px;
	}
	.transport .gap {
		width: 10px;
	}
	.ctl {
		width: 48px;
		height: 48px;
		display: grid;
		place-items: center;
		border-radius: 999px;
		color: var(--st-text);
	}
	.ctl:hover {
		background: rgba(255, 255, 255, 0.1);
	}
	.playbtn {
		width: 60px;
		height: 60px;
		display: grid;
		place-items: center;
		border-radius: 999px;
		background: var(--accent);
		color: var(--st-on-accent);
		box-shadow: 0 8px 24px rgba(0, 0, 0, 0.35);
	}
	.playbtn:hover {
		filter: brightness(1.08);
	}
	.seek {
		margin-top: 14px;
		max-width: 640px;
	}
	.close {
		position: absolute;
		top: 20px;
		left: 20px;
		z-index: 2;
		width: 48px;
		height: 48px;
		display: grid;
		place-items: center;
		border-radius: 999px;
		color: var(--st-text);
		background: rgba(11, 12, 15, 0.55);
		-webkit-backdrop-filter: blur(12px);
		backdrop-filter: blur(12px);
		border: 1px solid rgba(255, 255, 255, 0.08);
	}
	.close:hover {
		background: rgba(11, 12, 15, 0.8);
	}
	.close.static {
		position: static;
		margin-bottom: 16px;
	}
	.btn {
		display: inline-flex;
		align-items: center;
		gap: 8px;
		height: 46px;
		padding: 0 20px;
		border-radius: 999px;
		font-weight: 600;
		font-size: 15px;
		text-decoration: none;
	}
	.btn.line {
		border: 1px solid var(--st-border-3);
		color: var(--st-text);
		background: rgba(11, 12, 15, 0.35);
	}
	.btn.line:hover {
		background: var(--st-surface-2);
	}
	.btn:disabled {
		opacity: 0.6;
	}

	/* Up next: a compact glass panel over the right of the photo. */
	.queue {
		position: relative;
		/* In the row with cover and controls, bottoms aligned: the title above keeps the full width. */
		grid-area: queue;
		width: 320px;
		display: flex;
		flex-direction: column;
		background: rgba(11, 12, 15, 0.62);
		-webkit-backdrop-filter: blur(18px);
		backdrop-filter: blur(18px);
		border: 1px solid rgba(255, 255, 255, 0.06);
		border-radius: 12px;
		overflow: hidden;
	}
	.qhead {
		display: flex;
		align-items: center;
		gap: 6px;
		padding: 4px 4px 0 16px;
	}
	.qhead h2 {
		margin: 0;
		font-size: 17px;
	}
	.count {
		flex: 1 1 auto;
		color: var(--st-text-3);
		font-size: 12px;
		text-align: left;
	}
	.count.more {
		flex: 0 0 auto;
		margin-left: auto;
		min-height: 36px;
		padding: 0 12px;
		border-radius: 999px;
		color: var(--st-text-2);
		font-weight: 600;
	}
	.count.more:hover {
		color: var(--st-text);
		background: rgba(255, 255, 255, 0.08);
	}
	.qclose {
		width: 44px;
		height: 44px;
		display: grid;
		place-items: center;
		border-radius: 999px;
		color: var(--st-text-2);
	}
	.qclose:hover {
		background: var(--st-surface-2);
		color: var(--st-text);
	}
	.queue ol {
		list-style: none;
		margin: 0;
		padding: 0 6px 8px;
		overflow-y: auto;
		flex: 1 1 auto;
		scrollbar-width: thin;
	}
	/* Expanded: grows upward over the photo (bottom stays put), scrolls when long. */
	.queue.all {
		position: absolute;
		right: 0;
		bottom: 0;
		z-index: 2;
		max-height: calc(100cqh - 120px);
	}
	.queue .muted {
		padding: 0 16px;
	}
	.row {
		display: grid;
		grid-template-columns: 36px minmax(0, 1fr) auto;
		align-items: center;
		gap: 10px;
		width: 100%;
		min-height: 48px;
		padding: 4px 10px;
		border-radius: 6px;
		text-align: left;
	}
	.row:hover {
		background: rgba(255, 255, 255, 0.06);
	}
	.cov {
		width: 36px;
		height: 36px;
		border-radius: 3px;
		overflow: hidden;
		background: var(--st-ph-1);
	}
	.tt {
		display: flex;
		flex-direction: column;
		min-width: 0;
		line-height: 1.3;
	}
	.title,
	.sub2 {
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.title {
		font-size: 14px;
		font-weight: 500;
	}
	.sub2 {
		color: var(--st-text-2);
		font-size: 12px;
	}
	.dur {
		color: var(--st-text-3);
		font-size: 12px;
		font-variant-numeric: tabular-nums;
	}
	.muted {
		color: var(--st-text-2);
	}

	.about {
		padding: 40px 40px 0;
	}
	h2 {
		font-family: var(--st-font-head);
		font-weight: 700;
		font-size: 22px;
		letter-spacing: -0.02em;
		margin: 0 0 16px;
	}
	.about-cols {
		display: grid;
		grid-template-columns: minmax(0, 3fr) minmax(0, 2fr);
		gap: 40px;
		align-items: start;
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
		margin: 0;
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

	/* Narrower: the queue moves under the photo instead of over it. */
	@media (max-width: 1099px) {
		.stage {
			height: auto;
		}
		.stage :global(.hero.fill) {
			height: auto;
			min-height: 72vh;
			padding-top: 80px;
		}
		.np-grid {
			grid-template-columns: auto minmax(0, 1fr);
			grid-template-areas:
				'head head'
				'cover meta'
				'queue queue';
		}
		.np-grid.nocover {
			grid-template-columns: minmax(0, 1fr);
			grid-template-areas: 'head' 'meta' 'queue';
		}
		.queue,
		.queue.all {
			position: static;
			width: auto;
			max-height: 420px;
		}
		.about-cols {
			grid-template-columns: minmax(0, 1fr);
		}
	}
	@media (max-width: 699px) {
		.cover {
			width: 160px;
		}
		.about {
			padding: 32px 20px 0;
		}
	}
</style>
