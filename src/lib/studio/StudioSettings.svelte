<script lang="ts">
	// Studio-only settings: accent colour, which artist-info blocks show, Radio-modus presets.
	import { studioPrefs, setAccent, setInfo, ACCENTS } from '$lib/stores/studioPrefs.svelte';
	import RadioModePills from './RadioModePills.svelte';
	import RadioMeter from '$lib/components/RadioMeter.svelte';
	import ExtSyncSettings from './ExtSyncSettings.svelte';

	const toggles: { k: 'showHero' | 'showBio' | 'showCredits'; label: string; text: string }[] = [
		{ k: 'showHero', label: 'Grote artiestfoto', text: 'Brede foto boven de artiestpagina, als Plex die heeft.' },
		{ k: 'showBio', label: 'Biografie', text: 'De tekst onder "Over".' },
		{ k: 'showCredits', label: 'Credits', text: 'Rollen en namen, zodra er een bron voor credits is.' }
	];
</script>

<div class="group">
	<h2>Accentkleur</h2>
	<div class="swatches" role="radiogroup" aria-label="Accentkleur">
		{#each ACCENTS as a (a.id)}
			<button
				class="sw"
				class:on={studioPrefs.accent === a.id}
				style="--c: {a.id}"
				role="radio"
				aria-checked={studioPrefs.accent === a.id}
				aria-label={a.label}
				title={a.label}
				onclick={() => setAccent(a.id)}
			></button>
		{/each}
	</div>
</div>

<div class="group">
	<h2>Artiestinfo</h2>
	<ul class="switches">
		{#each toggles as t (t.k)}
			<li>
				<span class="txt">
					<span class="lbl" id={`sw-${t.k}`}>{t.label}</span>
					<span class="sub">{t.text}</span>
				</span>
				<button
					class="switch"
					role="switch"
					aria-checked={studioPrefs[t.k]}
					aria-labelledby={`sw-${t.k}`}
					onclick={() => setInfo(t.k, !studioPrefs[t.k])}
				><span></span></button>
			</li>
		{/each}
	</ul>
</div>

<ExtSyncSettings />

<div class="group" id="radio-modus">
	<h2>Radio-modus</h2>
	<p class="dim">
		Maakt elk nummer gelijkmatig, vol en luid, zoals een commerciële radiozender: niveaus tussen nummers
		worden gelijkgetrokken, een compressor en limiter houden het luid zonder te vervormen.
	</p>
	<RadioModePills />
	<RadioMeter nl />
</div>

<style>
	.swatches {
		display: flex;
		gap: 14px;
	}
	.sw {
		width: 44px;
		height: 44px;
		border-radius: 50%;
		background: var(--c);
		box-shadow: 0 0 0 2px var(--st-bg);
	}
	.sw.on {
		box-shadow:
			0 0 0 3px var(--st-bg),
			0 0 0 5px var(--c);
	}
	.switches {
		list-style: none;
		margin: 0;
		padding: 0;
		display: flex;
		flex-direction: column;
		gap: 4px;
	}
	.switches li {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 16px;
		min-height: 56px;
		padding: 6px 0;
		border-bottom: 1px solid var(--st-border-1);
	}
	.txt {
		display: flex;
		flex-direction: column;
	}
	.lbl {
		font-weight: 600;
	}
	.sub {
		color: var(--st-text-2);
		font-size: 13px;
	}
	.switch {
		flex: 0 0 auto;
		position: relative;
		width: 52px;
		height: 44px;
		padding: 0;
	}
	.switch::before {
		content: '';
		position: absolute;
		left: 0;
		right: 0;
		top: 50%;
		height: 28px;
		margin-top: -14px;
		border-radius: 999px;
		background: var(--st-border-3);
		transition: background 0.15s;
	}
	.switch span {
		position: absolute;
		top: 50%;
		left: 3px;
		width: 22px;
		height: 22px;
		margin-top: -11px;
		border-radius: 50%;
		background: var(--st-text);
		transition: transform 0.15s;
	}
	.switch[aria-checked='true']::before {
		background: var(--accent);
	}
	.switch[aria-checked='true'] span {
		transform: translateX(24px);
		background: var(--st-bg);
	}
</style>
