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
	import { studioCover } from './extCover.svelte';
	import StudioImg from './StudioImg.svelte';
	import Icon from '$lib/components/Icon.svelte';
	import { isLoved, toggleLove } from '$lib/stores/ratings.svelte';
	import type { Metadata } from '$lib/plex/types';
	import ArtistHero from './ArtistHero.svelte';
	import Sources from './Sources.svelte';
	import { getArtistInfo, getArtistInfoByName, formatLabel, type ArtistInfo, type Fact } from './artistInfo';
	import { fmtMs } from './format';

	/* eslint-disable @typescript-eslint/no-explicit-any */

	const track = $derived(currentTrack());
	const artistName = $derived(trackArtist(track));
	const loved = $derived(isLoved(track));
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
	// The album (fetched below for year/label) also covers tracks that arrive without any cover field.
	// Plex first (track, then its album); only when Plex has none, an outside cover (Deezer/Discogs).
	const coverThumb = $derived(studioCover(track));
	const queueLeft = $derived(Math.max(0, player.queue.length - player.index - 1));
	// The panel shows the next few songs so the photo stays visible; "Alle tonen" opens it up.
	const QUEUE_PEEK = 5;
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

	let aboutEl = $state<HTMLElement | null>(null);
	function toAbout() {
		aboutEl?.scrollIntoView({ behavior: 'smooth', block: 'start' });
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
		<!-- The stage fills the screen: a wide artist photo on top, a dark panel below. The cover sits
		     on the seam, half over the photo, and ties the two together. -->
		<div class="stage">
			<button class="close" onclick={close} aria-label="Sluiten (Esc)" title="Sluiten (Esc)">
				<Icon name="x" size={22} />
			</button>
			<div class="photo">
				<ArtistHero {info} fill fallbackSquare={coverThumb}><span></span></ArtistHero>
			</div>

			<div class="panel" class:nocover={!coverThumb} class:noqueue={!studioPrefs.showQueue}>
				{#if coverThumb}
					<div class="cover"><StudioImg src={coverThumb} w={560} /></div>
				{/if}

				<div class="meta">
					<p class="kicker">Nu aan het spelen</p>
					<h1>{track.title}</h1>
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
							<Icon name={player.playing ? 'pause' : 'play'} size={24} />
						</button>
						<button class="ctl" onclick={() => next()} aria-label="Volgende"><Icon name="next" size={22} /></button>
						<button
							class="ctl love"
							class:on={loved}
							onclick={() => toggleLove(track)}
							aria-pressed={loved}
							aria-label={loved ? 'Niet meer leuk' : 'Leuk'}
							title={loved ? 'Niet meer leuk' : 'Leuk'}
						>
							<Icon name={loved ? 'heart-filled' : 'heart'} size={22} />
						</button>
						<div class="seek">
							<Seekbar current={player.currentTime} duration={player.duration} onseek={seek} />
						</div>
					</div>
					<div class="actions">
						<button class="btn" onclick={songRadio} disabled={radioBusy}>
							<Icon name="radio" size={16} /> Songradio
						</button>
						{#if artistKey}
							<a class="btn" href={`/artist/${artistKey}`}><Icon name="artist" size={16} /> Artiest</a>
						{/if}
						{#if !studioPrefs.showQueue}
							<button class="btn" aria-pressed="false" onclick={() => setInfo('showQueue', true)}>
								<Icon name="queue" size={16} /> Wachtrij
							</button>
						{/if}
					</div>
				</div>

				{#if studioPrefs.showQueue}
					<aside class="queue" class:all={queueAll} aria-label="Wachtrij">
						<header class="qhead">
							<h2>Hierna</h2>
							{#if upNext.length > QUEUE_PEEK}
								<button class="qbtn" onclick={() => (queueAll = !queueAll)} aria-expanded={queueAll}>
									{queueAll ? 'Minder' : `Alle ${queueLeft}`}
								</button>
							{:else if queueLeft}
								<span class="count">{queueLeft} nummer{queueLeft === 1 ? '' : 's'}</span>
							{/if}
							<button class="qclose" onclick={() => setInfo('showQueue', false)} aria-label="Wachtrij sluiten">
								<Icon name="x" size={16} />
							</button>
						</header>
						{#if upNext.length}
							<ol>
								{#each queueShown as { t, i } (t.ratingKey + ':' + i)}
									<li>
										<button class="row" onclick={() => jumpTo(i)}>
											<span class="cov"><StudioImg src={studioCover(t)} w={72} /></span>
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

				{#if showBio || facts.length}
					<button class="down" onclick={toAbout} aria-label={`Meer over ${info?.name ?? artistName}`}>
						<Icon name="chevron-down" size={22} />
					</button>
				{/if}
			</div>
		</div>

		{#if showBio || facts.length}
			<section class="about" bind:this={aboutEl}>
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
	/* Fills the visible area (main is a size container, see StudioShell): photo grows, panel fits. */
	.stage {
		position: relative;
		display: flex;
		flex-direction: column;
	}
	/* The photo takes what the panel (~330px) leaves of the screen, but stays a wide band (at most
	   ~58% of the width) on tall/portrait windows. */
	.photo {
		flex: none;
		height: min(calc(100cqh - 330px), 58vw);
		min-height: 260px;
		position: relative;
	}
	.photo :global(.hero.fill) {
		height: 100%;
		min-height: 0;
	}
	.close {
		position: absolute;
		top: 20px;
		left: 20px;
		z-index: 3;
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

	/* The panel: cover · details + controls · up next. */
	.panel {
		position: relative;
		flex: 0 0 auto;
		display: grid;
		grid-template-columns: 240px minmax(0, 1fr) 340px;
		grid-template-areas: 'cover meta queue';
		column-gap: 36px;
		align-items: start;
		padding: 0 40px 40px;
		background: var(--st-bg);
	}
	.panel.nocover {
		grid-template-columns: minmax(0, 1fr) 340px;
		grid-template-areas: 'meta queue';
	}
	.panel.noqueue {
		grid-template-columns: 240px minmax(0, 1fr);
		grid-template-areas: 'cover meta';
	}
	.panel.nocover.noqueue {
		grid-template-columns: minmax(0, 1fr);
		grid-template-areas: 'meta';
	}
	.cover {
		grid-area: cover;
		position: relative;
		z-index: 2;
		width: 240px;
		aspect-ratio: 1;
		margin-top: -132px; /* on the seam: about half over the photo */
		border-radius: 6px;
		overflow: hidden;
		background: var(--st-ph-1);
		box-shadow:
			0 24px 60px rgba(0, 0, 0, 0.55),
			0 0 0 1px rgba(255, 255, 255, 0.06);
	}
	.meta {
		grid-area: meta;
		min-width: 0;
		padding-top: 18px;
	}
	.kicker {
		margin: 0 0 4px;
		color: var(--accent);
		font-size: 11px;
		font-weight: 600;
		letter-spacing: 0.16em;
		text-transform: uppercase;
	}
	h1 {
		margin: 0 0 8px;
		font-family: var(--st-font-head);
		font-weight: 700;
		font-size: clamp(24px, 2.4vw, 34px);
		line-height: 1.15;
		letter-spacing: -0.02em;
		overflow-wrap: anywhere;
	}
	.line {
		margin: 0 0 2px;
		font-size: 15px;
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
		margin: 4px 0 0;
		color: var(--st-text-3);
		font-size: 13px;
	}
	.transport {
		display: flex;
		align-items: center;
		gap: 6px;
		margin-top: 18px;
		max-width: 620px;
	}
	.ctl {
		flex: 0 0 auto;
		width: 44px;
		height: 44px;
		display: grid;
		place-items: center;
		border-radius: 999px;
		color: var(--st-text);
	}
	.ctl:hover {
		background: rgba(255, 255, 255, 0.08);
	}
	.playbtn {
		flex: 0 0 auto;
		width: 54px;
		height: 54px;
		display: grid;
		place-items: center;
		border-radius: 999px;
		background: var(--accent);
		color: var(--st-on-accent);
	}
	.playbtn:hover {
		filter: brightness(1.08);
	}
	.seek {
		flex: 1 1 auto;
		min-width: 0;
		margin-left: 14px;
	}
	.love.on {
		color: var(--accent);
	}
	.actions {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
		margin-top: 12px;
	}
	.btn {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		min-height: 44px;
		padding: 0 16px;
		border-radius: 999px;
		border: 1px solid var(--st-border-2);
		color: var(--st-text-2);
		font-weight: 600;
		font-size: 13px;
		text-decoration: none;
	}
	.btn:hover {
		color: var(--st-text);
		border-color: var(--st-border-3);
		background: var(--st-surface);
	}
	.btn:disabled {
		opacity: 0.6;
	}

	/* Up next */
	.queue {
		grid-area: queue;
		position: relative;
		min-width: 0;
		padding-top: 14px;
		display: flex;
		flex-direction: column;
	}
	/* Expanded: lifts over the photo (the panel stays put), scrolls when long. */
	.queue.all {
		position: absolute;
		right: 40px;
		bottom: 40px;
		width: 340px;
		z-index: 3;
		max-height: calc(100cqh - 120px);
		padding: 10px 6px 6px;
		background: rgba(11, 12, 15, 0.86);
		-webkit-backdrop-filter: blur(18px);
		backdrop-filter: blur(18px);
		border: 1px solid rgba(255, 255, 255, 0.08);
		border-radius: 12px;
	}
	.qhead {
		display: flex;
		align-items: center;
		gap: 6px;
		padding: 0 0 4px 10px;
	}
	.qhead h2 {
		margin: 0;
		font-family: var(--st-font-head);
		font-size: 16px;
		font-weight: 700;
	}
	.count {
		margin-left: auto;
		color: var(--st-text-3);
		font-size: 12px;
	}
	.qbtn {
		margin-left: auto;
		min-height: 36px;
		padding: 0 12px;
		border-radius: 999px;
		color: var(--st-text-2);
		font-size: 12px;
		font-weight: 600;
	}
	.qbtn:hover,
	.qclose:hover {
		color: var(--st-text);
		background: rgba(255, 255, 255, 0.08);
	}
	.qclose {
		width: 36px;
		height: 36px;
		display: grid;
		place-items: center;
		border-radius: 999px;
		color: var(--st-text-3);
	}
	.queue ol {
		list-style: none;
		margin: 0;
		padding: 0;
		overflow-y: auto;
		scrollbar-width: thin;
	}
	.row {
		display: grid;
		grid-template-columns: 36px minmax(0, 1fr) auto;
		align-items: center;
		gap: 10px;
		width: 100%;
		min-height: 44px;
		padding: 4px 10px;
		border-radius: 6px;
		text-align: left;
	}
	.row:hover {
		background: var(--st-surface);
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
		font-size: 13px;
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
		font-size: 13px;
		padding: 0 10px;
	}

	/* Scroll hint to the artist info below. */
	.down {
		position: absolute;
		left: 50%;
		bottom: 2px;
		margin-left: -22px;
		width: 44px;
		height: 36px;
		display: grid;
		place-items: center;
		border-radius: 999px;
		color: var(--st-text-3);
		animation: nudge 2.4s ease-in-out 1s 3;
	}
	.down:hover {
		color: var(--st-text);
		background: var(--st-surface);
	}
	@keyframes nudge {
		0%,
		100% {
			transform: translateY(0);
		}
		50% {
			transform: translateY(5px);
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.down {
			animation: none;
		}
	}

	/* About */
	.about {
		padding: 40px 40px 0;
	}
	.about h2 {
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

	/* Narrower: queue under the details. */
	@media (max-width: 1099px) {
		.panel,
		.panel.nocover,
		.panel.noqueue {
			grid-template-columns: 200px minmax(0, 1fr);
			grid-template-areas:
				'cover meta'
				'queue queue';
			row-gap: 20px;
		}
		.panel.nocover {
			grid-template-columns: minmax(0, 1fr);
			grid-template-areas: 'meta' 'queue';
		}
		.cover {
			width: 200px;
			margin-top: -100px;
		}
		.photo {
			height: min(46vw, 60cqh);
		}
		.queue.all {
			position: static;
			width: auto;
			max-height: 420px;
			background: none;
			border: 0;
			padding: 14px 0 0;
		}
		.about-cols {
			grid-template-columns: minmax(0, 1fr);
		}
	}
	@media (max-width: 699px) {
		.panel,
		.panel.noqueue {
			grid-template-columns: 120px minmax(0, 1fr);
			column-gap: 16px;
			padding: 0 20px 40px;
		}
		.cover {
			width: 120px;
			margin-top: -60px;
		}
		.transport {
			flex-wrap: wrap;
		}
		.seek {
			flex-basis: 100%;
			margin: 8px 0 0;
		}
		.about {
			padding: 32px 20px 0;
		}
	}
</style>
