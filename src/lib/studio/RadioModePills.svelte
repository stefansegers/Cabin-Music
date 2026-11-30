<script lang="ts">
	// Radio-modus as one row of pills: Uit · Licht · Radio · Max. A radio group (one choice).
	import { radio, setRadioOn, setRadioPreset } from '$lib/stores/radio.svelte';
	import { RADIO_PRESETS, RADIO_PRESET_IDS, type RadioPresetId } from '$lib/audio/radioPresets';

	function pick(p: RadioPresetId | 'off') {
		if (p === 'off') return setRadioOn(false);
		setRadioPreset(p);
		if (!radio.on) setRadioOn(true);
	}
	const STATUS: Record<string, string> = {
		waiting: 'Start bij het volgende nummer of zodra je op play drukt.',
		active: 'Actief.',
		unavailable: 'Niet beschikbaar in deze browser; muziek speelt gewoon door.'
	};
</script>

<div class="pills" role="radiogroup" aria-label="Radio-modus">
	<button role="radio" aria-checked={!radio.on} class="pill" class:on={!radio.on} onclick={() => pick('off')}>Uit</button>
	{#each RADIO_PRESET_IDS as p (p)}
		{@const on = radio.on && radio.preset === p}
		<button role="radio" aria-checked={on} class="pill" class:on onclick={() => pick(p)}>{RADIO_PRESETS[p].label}</button>
	{/each}
</div>
{#if radio.on && STATUS[radio.status]}
	<p class="status">{STATUS[radio.status]}{radio.status === 'unavailable' && radio.reason ? ` (${radio.reason})` : ''}</p>
{/if}

<style>
	.pills {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
	}
	.pill {
		min-height: 44px;
		padding: 0 20px;
		border-radius: 999px;
		border: 1px solid var(--st-border-3, var(--border));
		color: var(--st-text, var(--text));
		font-weight: 600;
		font-size: 14px;
	}
	.pill:hover {
		background: var(--st-surface-2, var(--surface));
	}
	.pill.on {
		background: var(--accent);
		border-color: var(--accent);
		color: var(--st-on-accent, #fff);
	}
	.status {
		margin: 10px 0 0;
		color: var(--st-text-2, var(--text-dim));
		font-size: 13px;
	}
</style>
