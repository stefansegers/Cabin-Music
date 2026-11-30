<script lang="ts">
	// Studio artist page: hero, popular songs + about, discography, similar artists, credits.
	// Every block hides itself when Plex has nothing for it — no empty frames.
	import { page } from '$app/state';
	import { activeSection } from '$lib/stores/library.svelte';
	import { player, playList, shuffleArtist, playArtistRadio } from '$lib/stores/player.svelte';
	import { radioGesture } from '$lib/stores/radio.svelte';
	import { studioPrefs } from '$lib/stores/studioPrefs.svelte';
	import Art from '$lib/components/Art.svelte';
	import Icon from '$lib/components/Icon.svelte';
	import type { Metadata } from '$lib/plex/types';
	import {
		getArtistInfo,
		getPopularTracks,
		getDiscography,
		getSimilarInLibrary,
		getReleaseExtras,
		getArtistPlayTracks,
		formatLabel,
		type ArtistInfo,
		type ReleaseExtra,
		type Fact
	} from './artistInfo';
	import { fmtMs, fmtDate, plural } from './format';

	const key = $derived(page.params.key ?? '');

	let info = $state<ArtistInfo | null>(null);
	let popular = $state<Metadata[]>([]);
	let albums = $state<Metadata[]>([]);
	let extras = $state<Map<string, ReleaseExtra>>(new Map());
	let similar = $state<Metadata[]>([]);
	let loading = $state(true);
	let error = $state<string | null>(null);
	let bioOpen = $state(false);
	let busy = $state<'' | 'play' | 'shuffle' | 'radio'>('');
	let sec: string | undefined;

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
		info = null;
		popular = [];
		albums = [];
		extras = new Map();
		similar = [];
		bioOpen = false;
		try {
			const i = await getArtistInfo(k, signal);
			if (signal.aborted) return;
			// The artist's own library (the active one may be another, e.g. a mixes library).
			sec = String(i?.artist.librarySectionID ?? activeSection()?.key ?? '') || undefined;
			const disc = sec ? await getDiscography(k, sec, signal) : [];
			if (signal.aborted) return;
			info = i;
			albums = disc;
			loading = false;
			// The rest fills in after the page is on screen.
			void getPopularTracks(k, sec, 5, signal)
				.then((p) => !signal.aborted && (popular = p))
				.catch(() => {});
			void getReleaseExtras(disc, signal)
				.then((x) => !signal.aborted && (extras = x))
				.catch(() => {});
			if (sec && i?.similarNames.length) {
				void getSimilarInLibrary(i.similarNames, sec, 8, signal)
					.then((s) => !signal.aborted && (similar = s.filter((a) => a.ratingKey !== k)))
					.catch(() => {});
			}
		} catch (e) {
			if (!signal.aborted) {
				error = e instanceof Error ? e.message : String(e);
				loading = false;
			}
		}
	}

	const a = $derived(info?.artist ?? null);
	const showHero = $derived(!!info?.heroArt && studioPrefs.showHero);
	const blurBg = $derived.by(() => {
		const b = info?.blur;
		if (!b) return '';
		return `radial-gradient(at 0% 0%, #${b.topLeft} 0, transparent 60%), radial-gradient(at 100% 0%, #${b.topRight} 0, transparent 60%), radial-gradient(at 0% 100%, #${b.bottomLeft} 0, transparent 60%), radial-gradient(at 100% 100%, #${b.bottomRight} 0, transparent 60%)`;
	});

	const trackCount = $derived(albums.reduce((n, al) => n + (al.leafCount ?? 0), 0));
	const statLine = $derived.by(() => {
		const parts: string[] = [];
		if (info?.genres.length) parts.push(info.genres.slice(0, 3).join(', '));
		if (info?.country) parts.push(info.country);
		if (albums.length) parts.push(plural(albums.length, 'album', 'albums'));
		if (trackCount) parts.push(plural(trackCount, 'nummer', 'nummers'));
		return parts.join(' · ');
	});

	const facts = $derived.by((): Fact[] => {
		const out: Fact[] = [];
		if (info?.country) out.push({ label: 'Herkomst', value: info.country });
		const labels = new Map<string, number>();
		for (const al of albums) if (al.studio) labels.set(al.studio, (labels.get(al.studio) ?? 0) + 1);
		const topLabels = [...labels.entries()].sort((x, y) => y[1] - x[1]).slice(0, 2).map(([l]) => l);
		if (topLabels.length) out.push({ label: topLabels.length > 1 ? 'Labels' : 'Label', value: topLabels.join(', ') });
		const last = Math.max(0, ...albums.map((al) => al.lastViewedAt ?? 0));
		if (last) out.push({ label: 'Laatst gespeeld', value: fmtDate(last) });
		const years = albums.map((al) => al.year).filter((y): y is number => !!y);
		if (years.length) {
			const lo = Math.min(...years);
			const hi = Math.max(...years);
			out.push({ label: 'Releases', value: lo === hi ? String(lo) : `${lo}–${hi}` });
		}
		if (info?.styles.length) out.push({ label: 'Stijl', value: info.styles.slice(0, 2).join(', ') });
		return out.slice(0, 4);
	});

	const showBio = $derived(!!info?.bio && studioPrefs.showBio);
	const showAbout = $derived(showBio || facts.length > 0);
	const bioLong = $derived((info?.bio.length ?? 0) > 420);
	const credits = $derived(studioPrefs.showCredits ? (info?.credits ?? []) : []);
	const nowKey = $derived(player.queue[player.index]?.ratingKey);

	function releaseSub(al: Metadata): string {
		const parts: string[] = [];
		if (al.year) parts.push(String(al.year));
		const f = formatLabel(extras.get(al.ratingKey)?.format);
		if (f) parts.push(f);
		return parts.join(' · ');
	}

	async function run(kind: 'play' | 'shuffle' | 'radio') {
		if (busy || !key) return;
		busy = kind;
		radioGesture();
		try {
			if (kind === 'shuffle') await shuffleArtist(key);
			else if (kind === 'radio') await playArtistRadio(key);
			else {
				const tracks = sec ? await getArtistPlayTracks(key, sec) : popular;
				if (tracks.length) playList(tracks, 0, { shuffle: false });
			}
		} finally {
			busy = '';
		}
	}

	function playPopular(i: number) {
		radioGesture();
		playList(popular, i, { shuffle: false });
	}
</script>

{#if loading}
	<div class="center"><div class="spinner" aria-label="Laden"></div></div>
{:else if error}
	<p class="err">{error}</p>
{:else if a && info}
	<article class="artist">
		<header class="hero" class:wide={showHero} class:flat={!showHero}>
			{#if showHero}
				<div class="hero-img"><Art thumb={info.heroArt} w={1920} h={1080} /></div>
			{:else if blurBg}
				<div class="hero-blur" style="background: {blurBg}"></div>
			{/if}
			<div class="hero-fade"></div>
			<div class="hero-body">
				{#if a.thumb}
					<div class="avatar"><Art thumb={a.thumb} w={336} /></div>
				{/if}
				<div class="hero-text">
					<p class="kicker">Artiest</p>
					<h1>{a.title}</h1>
					{#if statLine}<p class="stats">{statLine}</p>{/if}
					<div class="actions">
						<button class="btn fill" onclick={() => run('play')} disabled={!!busy}>
							<Icon name="play" size={18} /> Afspelen
						</button>
						<button class="btn line" onclick={() => run('shuffle')} disabled={!!busy}>
							<Icon name="shuffle" size={18} /> Shuffle
						</button>
						<button class="btn line" onclick={() => run('radio')} disabled={!!busy}>
							<Icon name="radio" size={18} /> Artiestradio
						</button>
					</div>
				</div>
			</div>
		</header>

		<div class="body">
			{#if popular.length || showAbout}
				<div class="cols" class:single={!popular.length || !showAbout}>
					{#if popular.length}
						<section class="popular">
							<h2>Populair</h2>
							<ol>
								{#each popular as t, i (t.ratingKey)}
									<li>
										<button class="row" class:now={nowKey === t.ratingKey} onclick={() => playPopular(i)}>
											<span class="n">{i + 1}</span>
											<span class="cov"><Art thumb={t.parentThumb ?? t.thumb} w={88} /></span>
											<span class="tt">
												<span class="title">{t.title}</span>
												{#if t.parentTitle}<span class="sub">{t.parentTitle}</span>{/if}
											</span>
											<span class="plays">{t.viewCount ? `${t.viewCount}× gespeeld` : ''}</span>
											<span class="dur">{fmtMs(t.duration)}</span>
										</button>
									</li>
								{/each}
							</ol>
						</section>
					{/if}

					{#if showAbout}
						<section class="about">
							<h2>Over</h2>
							{#if showBio}
								<p class="bio" class:open={bioOpen}>{info.bio}</p>
								{#if bioLong}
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
							{#if info.sources.length}
								<p class="source">Bron: {info.sources.join(', ')}</p>
							{/if}
						</section>
					{/if}
				</div>
			{/if}

			{#if albums.length}
				<section class="disc">
					<h2>Discografie</h2>
					<div class="grid">
						{#each albums as al (al.ratingKey)}
							<a class="rel" href={`/album/${al.ratingKey}`}>
								<span class="rel-cov"><Art thumb={al.thumb} w={320} /></span>
								<span class="rel-title">{al.title}</span>
								<span class="rel-sub">{releaseSub(al)}</span>
							</a>
						{/each}
					</div>
				</section>
			{/if}

			{#if similar.length}
				<section class="similar">
					<h2>Vergelijkbare artiesten</h2>
					<div class="sim-row">
						{#each similar as s (s.ratingKey)}
							<a class="sim" href={`/artist/${s.ratingKey}`}>
								<span class="sim-img"><Art thumb={s.thumb} w={168} /></span>
								<span class="sim-name">{s.title}</span>
							</a>
						{/each}
					</div>
				</section>
			{/if}

			{#if credits.length}
				<section class="credits">
					<h2>Credits</h2>
					<ul class="chips">
						{#each credits as c (c.role + c.name)}
							<li class="chip"><span class="role">{c.role}</span> {c.name}</li>
						{/each}
					</ul>
				</section>
			{/if}
		</div>
	</article>
{/if}

<style>
	.artist {
		padding-bottom: 48px;
	}
	h2 {
		font-family: var(--st-font-head);
		font-weight: 700;
		font-size: 22px;
		letter-spacing: -0.02em;
		margin: 0 0 16px;
	}

	/* Hero */
	.hero {
		position: relative;
		display: flex;
		align-items: flex-end;
		overflow: hidden;
	}
	.hero.wide {
		height: 460px;
	}
	.hero.flat {
		min-height: 340px;
	}
	.hero-img,
	.hero-blur {
		position: absolute;
		inset: 0;
	}
	.hero-blur {
		opacity: 0.55;
	}
	.hero-img :global(img) {
		object-position: center 25%;
	}
	.hero-fade {
		position: absolute;
		inset: 0;
		background:
			linear-gradient(to bottom, rgba(11, 12, 15, 0) 0%, rgba(11, 12, 15, 0.35) 50%, #0b0c0f 100%),
			linear-gradient(to right, rgba(11, 12, 15, 0.55) 0%, rgba(11, 12, 15, 0) 60%);
	}
	.hero-body {
		position: relative;
		display: flex;
		align-items: flex-end;
		gap: 28px;
		padding: 0 40px 32px;
		width: 100%;
	}
	.avatar {
		flex: 0 0 auto;
		width: 168px;
		height: 168px;
		border-radius: 50%;
		overflow: hidden;
		border: 3px solid var(--st-bg);
		background: var(--st-ph-2);
	}
	.hero-text {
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
		margin: 4px 0 6px;
		font-family: var(--st-font-head);
		font-weight: 700;
		font-size: clamp(40px, 6vw, 72px);
		line-height: 1;
		letter-spacing: -0.03em;
		overflow-wrap: anywhere;
	}
	.stats {
		margin: 0 0 18px;
		color: var(--st-text-2);
		font-size: 14px;
	}
	.actions {
		display: flex;
		flex-wrap: wrap;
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
		transition: filter 0.15s, background 0.15s;
	}
	.btn.fill {
		background: var(--accent);
		color: var(--st-on-accent);
	}
	.btn.fill:hover {
		filter: brightness(1.08);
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
		cursor: progress;
	}

	/* Body */
	.body {
		padding: 32px 40px 0;
		display: flex;
		flex-direction: column;
		gap: 48px;
	}
	.cols {
		display: grid;
		grid-template-columns: 3fr 2fr;
		gap: 40px;
	}
	.cols.single {
		grid-template-columns: minmax(0, 1fr);
		max-width: 900px;
	}
	.popular ol {
		list-style: none;
		margin: 0;
		padding: 0;
	}
	.row {
		display: grid;
		grid-template-columns: 24px 44px minmax(0, 1fr) auto 52px;
		align-items: center;
		gap: 14px;
		width: 100%;
		min-height: 60px;
		padding: 8px 10px;
		border-radius: 8px;
		text-align: left;
	}
	.row:hover {
		background: var(--st-surface);
	}
	.row.now .title,
	.row.now .n {
		color: var(--accent);
	}
	.n {
		color: var(--st-text-3);
		font-variant-numeric: tabular-nums;
		text-align: right;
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
	.sub {
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.title {
		font-weight: 500;
	}
	.sub {
		color: var(--st-text-2);
		font-size: 13px;
	}
	.plays,
	.dur {
		color: var(--st-text-3);
		font-size: 13px;
		font-variant-numeric: tabular-nums;
		white-space: nowrap;
	}
	.dur {
		text-align: right;
	}

	.about {
		min-width: 0;
	}
	.bio {
		margin: 0;
		color: var(--st-text-2);
		line-height: 1.65;
		white-space: pre-line;
		display: -webkit-box;
		-webkit-line-clamp: 6;
		line-clamp: 6;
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
		color: var(--st-text);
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
		letter-spacing: 0.04em;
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

	.grid {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(160px, 1fr));
		gap: 24px 20px;
	}
	.rel {
		display: flex;
		flex-direction: column;
		gap: 2px;
		text-decoration: none;
		min-width: 0;
	}
	.rel-cov {
		aspect-ratio: 1;
		border-radius: 6px;
		overflow: hidden;
		background: var(--st-ph-1);
		margin-bottom: 8px;
		transition: transform 0.15s;
	}
	.rel:hover .rel-cov {
		transform: translateY(-2px);
	}
	.rel-title {
		font-weight: 500;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.rel-sub {
		color: var(--st-text-2);
		font-size: 13px;
		min-height: 1.4em;
	}

	.sim-row {
		display: flex;
		flex-wrap: wrap;
		gap: 24px;
	}
	.sim {
		width: 100px;
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 8px;
		text-decoration: none;
		text-align: center;
	}
	.sim-img {
		width: 84px;
		height: 84px;
		border-radius: 50%;
		overflow: hidden;
		background: var(--st-ph-2);
	}
	.sim-name {
		font-size: 13px;
		font-weight: 500;
		line-height: 1.3;
	}
	.sim:hover .sim-name {
		text-decoration: underline;
	}

	.chips {
		list-style: none;
		margin: 0;
		padding: 0;
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
	}
	.chip {
		padding: 8px 14px;
		border-radius: 999px;
		border: 1px solid var(--st-border-2);
		font-size: 13px;
	}
	.role {
		color: var(--st-text-3);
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

	@media (max-width: 1099px) {
		.cols {
			grid-template-columns: minmax(0, 1fr);
		}
	}
	@media (max-width: 699px) {
		.hero.wide {
			height: 380px;
		}
		.hero-body {
			flex-direction: column;
			align-items: flex-start;
			gap: 14px;
			padding: 0 20px 24px;
		}
		.avatar {
			width: 112px;
			height: 112px;
		}
		.body {
			padding: 24px 20px 0;
		}
		.row {
			grid-template-columns: 20px 44px minmax(0, 1fr) 48px;
		}
		.plays {
			display: none;
		}
		.grid {
			grid-template-columns: repeat(auto-fill, minmax(130px, 1fr));
		}
	}
</style>
