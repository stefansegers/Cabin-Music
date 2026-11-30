<script lang="ts">
	import {
		decadeOpts,
		setSkipCompilations,
		toggleDecade,
		buildDecades,
		cachedDecades,
		type Decade
	} from '$lib/plex/decades.svelte';
	import { library, setActive, activeSection } from '$lib/stores/library.svelte';
	import { theme, setTheme, type ThemeChoice } from '$lib/stores/theme.svelte';
	import { drive, setDrive, type Drive } from '$lib/stores/drive.svelte';
	import { scale, setScale, SCALES } from '$lib/stores/scale.svelte';
	import { columns, toggleColumn, COLUMNS } from '$lib/stores/columns.svelte';
	import {
		quality,
		setQuality,
		QUALITY_LABEL,
		QUALITY_KBPS,
		type Quality
	} from '$lib/stores/quality.svelte';
	import {
		invalidatePrefetch,
		keepAlive,
		setKeepAlive,
		autoplay,
		setAutoplay,
		gapless,
		setGapless,
		gaplessOrig,
		setGaplessOriginalMp3,
		smooth,
		setSmooth,
		type KeepAlive
	} from '$lib/stores/player.svelte';
	import { session } from '$lib/stores/session.svelte';
	import { radio, setRadioOn, setRadioPreset, radioMeter } from '$lib/stores/radio.svelte';
	import { RADIO_PRESETS, RADIO_PRESET_IDS } from '$lib/audio/radioPresets';
	import { toggleDebug } from '$lib/stores/debug.svelte';
	import { flowOpts, setFlow } from '$lib/plex/keytags.svelte';
	import { mixOpts, setExcludeMixes, notMixIds, setNotMix, mixReleaseById } from '$lib/plex/mixes.svelte';
	import { signOut } from '$lib/plex/auth';
	import { look } from '$lib/stores/look.svelte';
	import LookSettings from '$lib/studio/LookSettings.svelte';
	import StudioSettings from '$lib/studio/StudioSettings.svelte';
	import HomeLayoutSettings from '$lib/components/HomeLayoutSettings.svelte';

	const studio = $derived(look.resolved === 'studio');

	const themes: ThemeChoice[] = ['auto', 'light', 'dark'];
	const drives: { id: Drive; label: string }[] = [
		{ id: 'lhd', label: 'Left' },
		{ id: 'rhd', label: 'Right' }
	];
	const qualities: Quality[] = ['original', 'high', 'medium', 'low'];
	const keepModes: { id: KeepAlive; label: string }[] = [
		{ id: 'tone', label: 'Inaudible tone' },
		{ id: 'silent', label: 'Silence' },
		{ id: 'off', label: 'Off' }
	];

	// The decades the active library has music for (same list Home shows).
	let decadeList = $state<Decade[]>([]);
	$effect(() => {
		const sec = activeSection();
		if (!sec) return;
		decadeList = cachedDecades(sec.key) ?? [];
		const ctrl = new AbortController();
		buildDecades(sec.key, ctrl.signal)
			.then((d) => {
				if (!ctrl.signal.aborted) decadeList = d;
			})
			.catch(() => {});
		return () => ctrl.abort();
	});

	// Radio-modus gain-reduction meter: polled while the mode is processing.
	let meter = $state({ reduction: 0, agc: 0 });
	$effect(() => {
		if (radio.status !== 'active') {
			meter = { reduction: 0, agc: 0 };
			return;
		}
		const id = setInterval(() => (meter = radioMeter()), 120);
		return () => clearInterval(id);
	});
	const RADIO_STATUS: Record<string, string> = {
		off: '',
		waiting: 'Starts when you press play (or with the next song).',
		active: '',
		unavailable: 'Not available here'
	};

	function pickQuality(q: Quality) {
		setQuality(q);
		invalidatePrefetch(); // next track re-primes at the new quality
	}
</script>

<section class="page settings">
	<h1>Settings</h1>

	<LookSettings />
	{#if studio}<StudioSettings />{/if}

	<div class="group">
		<h2>Library</h2>
		<p class="dim">Cabin shows one music library at a time.</p>
		<div class="chips">
			{#each library.sections as s (s.key)}
				<button class="chip" class:sel={s.key === library.activeId} onclick={() => setActive(s.key)}>
					{s.title}
				</button>
			{/each}
		</div>
	</div>

	<HomeLayoutSettings />

	{#if !studio}
	<div class="group">
		<h2>Appearance</h2>
		<div class="seg">
			{#each themes as t (t)}
				<button class="seg-btn" class:sel={theme.choice === t} onclick={() => setTheme(t)}>{t}</button>
			{/each}
		</div>
	</div>
	{/if}

	{#if !studio}
	<div class="group">
		<h2>Display size</h2>
		<p class="dim">Scales the whole interface. Turn it down if everything looks too big on your screen.</p>
		<div class="seg">
			{#each SCALES as s (s)}
				<button class="seg-btn" class:sel={scale.value === s} onclick={() => setScale(s)}>
					{Math.round(s * 100)}%
				</button>
			{/each}
		</div>
	</div>
	{/if}

	<div class="group">
		<h2>Track list columns</h2>
		<p class="dim">
			What playlists and albums show next to each song. Just for this device — a phone has less room
			than the car.
		</p>
		<div class="seg">
			{#each COLUMNS as c (c.id)}
				<button class="seg-btn" class:sel={columns[c.id]} onclick={() => toggleColumn(c.id)}>
					{c.label}
				</button>
			{/each}
		</div>
	</div>

	{#if !studio}
	<div class="group">
		<h2>Driver side</h2>
		<p class="dim">
			Right-hand drive moves the menu and the on-screen controls to the side nearest you.
		</p>
		<div class="seg">
			{#each drives as d (d.id)}
				<button class="seg-btn" class:sel={drive.side === d.id} onclick={() => setDrive(d.id)}>
					{d.label}
				</button>
			{/each}
		</div>
	</div>
	{/if}

	<div class="group">
		<h2>Audio quality</h2>
		<p class="dim">
			Original streams your files untouched — lossless if your library is FLAC/ALAC. The lower
			settings transcode to MP3 to save data on cellular or relay connections.
		</p>
		<div class="seg">
			{#each qualities as q (q)}
				<button class="seg-btn" class:sel={quality.choice === q} onclick={() => pickQuality(q)}>
					{QUALITY_LABEL[q]}{#if q !== 'original'}&nbsp;· {QUALITY_KBPS[q]}k{/if}
				</button>
			{/each}
		</div>
	</div>

	{#if !studio}
	<div class="group">
		<h2>Radio-modus</h2>
		<p class="dim">
			Makes every song sound even, dense and punchy, like a commercial radio station: levels between
			songs are evened out, and a compressor and limiter keep it loud without ever clipping.
		</p>
		<div class="seg">
			<button class="seg-btn" class:sel={radio.on} onclick={() => setRadioOn(true)}>On</button>
			<button class="seg-btn" class:sel={!radio.on} onclick={() => setRadioOn(false)}>Off</button>
		</div>
		<div class="seg presets" class:off={!radio.on}>
			{#each RADIO_PRESET_IDS as p (p)}
				<button
					class="seg-btn"
					class:sel={radio.preset === p}
					disabled={!radio.on}
					onclick={() => setRadioPreset(p)}>{RADIO_PRESETS[p].label}</button
				>
			{/each}
		</div>
		{#if radio.status === 'unavailable'}
			<p class="dim status">{RADIO_STATUS.unavailable}: {radio.reason}. Music plays normally.</p>
		{:else if radio.status === 'waiting'}
			<p class="dim status">{RADIO_STATUS.waiting}</p>
		{:else if radio.status === 'active'}
			<div class="meter" aria-label="Gain reduction">
				<span class="meter-label">Compression</span>
				<span class="meter-bar"><span style="width: {Math.min(100, (meter.reduction / 20) * 100)}%"></span></span>
				<span class="meter-val">{meter.reduction.toFixed(1)} dB</span>
			</div>
			<div class="meter" aria-label="Level rider">
				<span class="meter-label">Level</span>
				<span class="meter-val">{meter.agc >= 0 ? '+' : ''}{meter.agc.toFixed(1)} dB</span>
			</div>
		{/if}
	</div>
	{/if}

	<div class="group">
		<h2>Autoplay</h2>
		<p class="dim">
			When an album, folder or song ends, keep playing music that sounds like it (Plex sonic
			analysis), so there's never silence.
		</p>
		<div class="seg">
			<button class="seg-btn" class:sel={autoplay.on} onclick={() => setAutoplay(true)}>On</button>
			<button class="seg-btn" class:sel={!autoplay.on} onclick={() => setAutoplay(false)}>Off</button>
		</div>
	</div>

	{#if decadeList.length}
		<div class="group">
			<h2>Decades on Home</h2>
			<p class="dim">Which decade stations show on Home. Tap to turn one on or off.</p>
			<div class="seg">
				{#each decadeList as d (d.id)}
					<button
						class="chip"
						class:sel={!decadeOpts.hidden.includes(d.start)}
						aria-pressed={!decadeOpts.hidden.includes(d.start)}
						onclick={() => toggleDecade(d.start)}>{d.label}</button
					>
				{/each}
			</div>
		</div>
	{/if}

	<div class="group">
		<h2>Decade radio: skip compilations</h2>
		<p class="dim">
			Plex only knows the year of the album, so a 1985 hit on a 2003 compilation would count as the
			2000s. With this on, the Decades stations leave out albums that look back — best-ofs,
			"classics", "back to the 80s" — but keep compilations from the decade itself.
		</p>
		<div class="seg">
			<button class="seg-btn" class:sel={decadeOpts.skipCompilations} onclick={() => setSkipCompilations(true)}>On</button>
			<button class="seg-btn" class:sel={!decadeOpts.skipCompilations} onclick={() => setSkipCompilations(false)}>Off</button>
		</div>
	</div>

	<div class="group">
		<h2>Gapless albums</h2>
		<p class="dim">
			Tracks of the same album — DJ mixes split into tracks, live albums — flow into each other
			without a pause. FLAC albums play the original files, lossless; other formats stream as MP3.
			If the car's media controls misbehave, turn it off.
		</p>
		<div class="seg">
			<button class="seg-btn" class:sel={gapless.on} onclick={() => setGapless(true)}>On</button>
			<button class="seg-btn" class:sel={!gapless.on} onclick={() => setGapless(false)}>Off</button>
		</div>
		<p class="dim">
			Experimental: join MP3 albums and mixes from the original files, cutting each track's encoder
			delay exactly, instead of Plex's converted copy. The joins come closest to seamless; if a file
			won't play this way, it falls back to the normal way.
		</p>
		<div class="seg">
			<button class="seg-btn" class:sel={gaplessOrig.on} onclick={() => setGaplessOriginalMp3(true)}
				>Original MP3s</button
			>
			<button class="seg-btn" class:sel={!gaplessOrig.on} onclick={() => setGaplessOriginalMp3(false)}
				>Converted (default)</button
			>
		</div>
	</div>

	<div class="group">
		<h2>Mixes & live albums</h2>
		<p class="dim">
			Tracks from DJ mixes, megamixes and live albums run into each other, so a single one on its own
			starts and stops mid-flow. Cabin recognises them by how their tracks end, keeps them out of
			radio, autoplay, Daily Mixes and decades, and lists them under "Mixes & live" on Home, where
			they play as a whole, gapless.
		</p>
		<div class="seg">
			<button class="seg-btn" class:sel={mixOpts.exclude} onclick={() => setExcludeMixes(true)}>Keep out of radio</button>
			<button class="seg-btn" class:sel={!mixOpts.exclude} onclick={() => setExcludeMixes(false)}>Mix in</button>
		</div>
		{#if notMixIds().length}
			<p class="dim">Marked "not a mix" (tap to undo):</p>
			<div class="seg">
				{#each notMixIds() as id (id)}
					<button class="seg-btn" onclick={() => setNotMix(id, false)}>
						{mixReleaseById(id)?.title ?? id.split('/').pop()} ✕
					</button>
				{/each}
			</div>
		{/if}
	</div>

	<div class="group">
		<h2>Songs that mix well</h2>
		<p class="dim">
			When autoplay or Song radio picks what comes next, it prefers a song in the same or a
			neighbouring key on the Camelot wheel, at a similar tempo, so one song flows into the next.
			Uses the BPM and key from Mixed In Key; without those it picks as before.
		</p>
		<div class="seg">
			<button class="seg-btn" class:sel={flowOpts.on} onclick={() => setFlow(true)}>On</button>
			<button class="seg-btn" class:sel={!flowOpts.on} onclick={() => setFlow(false)}>Off</button>
		</div>
	</div>

	<div class="group">
		<h2>Smooth transitions</h2>
		<p class="dim">
			When a song fades out, the next one starts as soon as it has gone quiet, instead of after the
			fade or trailing silence, and silence at the start of a song is skipped. Uses Plex's loudness
			analysis. Songs of the same album are left to play as they were made.
		</p>
		<div class="seg">
			<button class="seg-btn" class:sel={smooth.on} onclick={() => setSmooth(true)}>On</button>
			<button class="seg-btn" class:sel={!smooth.on} onclick={() => setSmooth(false)}>Off</button>
		</div>
	</div>

	<div class="group">
		<h2>Between tracks</h2>
		<p class="dim">
			Cabin plays a signal you can't hear alongside the music, so the car doesn't switch back to its
			own media between songs or stop the queue when the browser is closed. If that misbehaves, try
			Silence, then Off.
		</p>
		<div class="seg">
			{#each keepModes as k (k.id)}
				<button class="seg-btn" class:sel={keepAlive.mode === k.id} onclick={() => setKeepAlive(k.id)}>
					{k.label}
				</button>
			{/each}
		</div>
	</div>

	<div class="group">
		<h2>Connection</h2>
		<dl class="info">
			<dt>Server</dt>
			<dd>{session.active?.serverName ?? '—'}</dd>
			<dt>Type</dt>
			<dd>{session.active?.connType ?? '—'}</dd>
			<dt>Account</dt>
			<dd>{session.account?.username ?? session.account?.title ?? '—'}</dd>
		</dl>
		<button class="danger" onclick={signOut}>Sign out</button>
	</div>

	<div class="group">
		<h2>Diagnostics</h2>
		<p class="dim">Connection status, recent network calls, and errors — handy if something will not load.</p>
		<button class="diag" onclick={toggleDebug}>Open diagnostics</button>
	</div>
</section>

<style>
	.settings {
		max-width: 47.5rem;
	}
	/* :global so the Uiterlijk/Studio blocks (own components) get the same group + heading style. */
	.settings :global(.group) {
		margin-bottom: 2.5rem;
	}
	.settings :global(h2) {
		margin: 0 0 0.75rem;
		font-size: 1rem;
		font-weight: 600;
		color: var(--text-dim);
		text-transform: uppercase;
		letter-spacing: 0.06em;
	}
	.chips,
	.seg {
		display: flex;
		flex-wrap: wrap;
		gap: 0.6rem;
	}
	.chip,
	.seg-btn {
		min-height: 3.5rem;
		padding: 0 1.25rem;
		border-radius: 999px;
		background: var(--surface);
		color: var(--text);
		font-size: 1rem;
		font-weight: 600;
	}
	.seg-btn {
		text-transform: capitalize;
	}
	.chip.sel,
	.seg-btn.sel {
		background: var(--accent);
		color: #fff;
	}
	.info {
		display: grid;
		grid-template-columns: max-content 1fr;
		gap: 0.4rem 1.5rem;
		margin: 0 0 1.5rem;
	}
	.info dt {
		color: var(--text-dim);
	}
	.info dd {
		margin: 0;
		word-break: break-word;
	}
	.danger,
	.diag {
		min-height: var(--tap-min);
		padding: 0 2rem;
		border-radius: var(--radius);
		background: var(--surface);
		color: var(--accent);
		font-size: 1.05rem;
		font-weight: 600;
	}
	.diag {
		color: var(--text);
	}
	.dim {
		margin: 0 0 0.75rem;
	}
	.presets {
		margin-top: 0.75rem;
	}
	.presets.off {
		opacity: 0.4;
	}
	.presets .seg-btn {
		min-width: 7rem;
		text-transform: none;
	}
	.status {
		margin-top: 0.75rem;
	}
	.meter {
		display: flex;
		align-items: center;
		gap: 0.9rem;
		margin-top: 1rem;
		font-variant-numeric: tabular-nums;
	}
	.meter-label {
		color: var(--text-dim);
	}
	.meter-bar {
		flex: 1;
		max-width: 20rem;
		height: 0.6rem;
		border-radius: 999px;
		background: var(--surface);
		overflow: hidden;
	}
	.meter-bar span {
		display: block;
		height: 100%;
		background: var(--accent);
		transition: width 0.1s linear;
	}
	.meter-val {
		min-width: 4.5rem;
		text-align: right;
	}
</style>
