<script lang="ts">
	// Studio player bar: cover, title/artist, transport, progress in the accent colour and the
	// active Radio-modus preset. Drives the shared player; the cover opens the shared Now Playing.
	import { page } from '$app/state';
	import { player, currentTrack, toggle, next, prev, seek } from '$lib/stores/player.svelte';
	import { radio } from '$lib/stores/radio.svelte';
	import { RADIO_PRESETS } from '$lib/audio/radioPresets';
	import { trackArtist, trackArtistHref } from '$lib/plex/artist';
	import { studioCover } from './extCover.svelte';
	import StudioImg from './StudioImg.svelte';
	import Icon from '$lib/components/Icon.svelte';
	import Seekbar from '$lib/components/Seekbar.svelte';
	import { isLoved, toggleLove } from '$lib/stores/ratings.svelte';

	const track = $derived(currentTrack());
	const artistHref = $derived(trackArtistHref(track));
	const loved = $derived(isLoved(track));
	const radioLabel = $derived(
		radio.on && radio.status !== 'unavailable' ? RADIO_PRESETS[radio.preset].label : null
	);
</script>

{#if track}
	<footer class="bar">
		<div class="meta">
			<a
				class="cover"
				href="/nu"
				aria-label="Nu aan het spelen"
				aria-current={page.url.pathname === '/nu' ? 'page' : undefined}
			>
				<StudioImg src={studioCover(track)} w={112} />
			</a>
			<div class="txt">
				<a class="title" href="/nu">{track.title}</a>
				{#if artistHref}
					<a class="artist" href={artistHref}>{trackArtist(track)}</a>
				{:else}
					<span class="artist">{trackArtist(track)}</span>
				{/if}
			</div>
			<button
				class="love"
				class:on={loved}
				onclick={() => toggleLove(track)}
				aria-pressed={loved}
				aria-label={loved ? 'Niet meer leuk' : 'Leuk'}
				title={loved ? 'Niet meer leuk' : 'Leuk'}
			>
				<Icon name={loved ? 'heart-filled' : 'heart'} size={20} />
			</button>
		</div>

		<div class="center">
			<div class="controls">
				<button class="ctl" onclick={prev} aria-label="Vorige"><Icon name="prev" size={20} /></button>
				<button class="play" onclick={toggle} aria-label={player.playing ? 'Pauze' : 'Afspelen'}>
					<Icon name={player.playing ? 'pause' : 'play'} size={22} />
				</button>
				<button class="ctl" onclick={() => next()} aria-label="Volgende"><Icon name="next" size={20} /></button>
			</div>
			<div class="progress">
				<div class="seek"><Seekbar current={player.currentTime} duration={player.duration} onseek={seek} /></div>
			</div>
		</div>

		<div class="right">
			{#if radioLabel}
				<a
					class="badge"
					class:waiting={radio.status === 'waiting'}
					href="/settings#radio-modus"
					title={radio.status === 'waiting' ? 'Radio-modus start bij het volgende nummer' : 'Radio-modus actief'}
				>
					<Icon name="radio" size={16} /> Radio-modus · {radioLabel}
				</a>
			{/if}
		</div>
	</footer>

{/if}

<style>
	.bar {
		grid-column: 1 / -1;
		grid-row: -2 / -1;
		position: sticky;
		bottom: 0;
		display: grid;
		grid-template-columns: minmax(0, 1fr) minmax(0, 2fr) minmax(0, 1fr);
		align-items: center;
		gap: 24px;
		padding: 12px 20px;
		background: var(--st-surface);
		border-top: 1px solid var(--st-border-2);
		z-index: 5;
	}
	.meta {
		display: flex;
		align-items: center;
		gap: 14px;
		min-width: 0;
	}
	.cover {
		flex: 0 0 auto;
		width: 56px;
		height: 56px;
		padding: 0;
		border-radius: 4px;
		overflow: hidden;
		background: var(--st-ph-1);
	}
	.txt {
		display: flex;
		flex-direction: column;
		min-width: 0;
	}
	.title,
	.artist {
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
		text-decoration: none;
	}
	.title {
		color: var(--st-text);
		font-weight: 600;
	}
	.artist {
		color: var(--st-text-2);
		font-size: 13px;
	}
	a.title:hover,
	a.artist:hover {
		text-decoration: underline;
	}
	.love {
		flex: 0 0 auto;
		width: 40px;
		height: 40px;
		border-radius: 999px;
		display: grid;
		place-items: center;
		color: var(--st-text-2);
	}
	.love:hover {
		color: var(--st-text);
		background: var(--st-surface-2);
	}
	.love.on {
		color: var(--accent);
	}
	.center {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 4px;
		min-width: 0;
	}
	.controls {
		display: flex;
		align-items: center;
		gap: 8px;
	}
	.ctl,
	.play {
		width: 44px;
		height: 44px;
		border-radius: 999px;
		display: grid;
		place-items: center;
		color: var(--st-text-2);
	}
	.ctl:hover {
		color: var(--st-text);
		background: var(--st-surface-2);
	}
	.play {
		background: var(--st-text);
		color: var(--st-bg);
	}
	.progress {
		display: flex;
		align-items: center;
		gap: 10px;
		width: 100%;
		max-width: 640px;
	}
	.seek {
		flex: 1 1 auto;
		/* The shared seekbar draws its fill in --accent. */
	}
	.right {
		display: flex;
		justify-content: flex-end;
	}
	.badge {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		min-height: 32px;
		padding: 0 12px;
		border-radius: 999px;
		border: 1px solid var(--accent);
		color: var(--accent);
		font-size: 12px;
		font-weight: 600;
		text-decoration: none;
		white-space: nowrap;
	}
	.badge.waiting {
		border-color: var(--st-border-3);
		color: var(--st-text-2);
	}
	@media (max-width: 899px) {
		.bar {
			grid-template-columns: minmax(0, 1fr) auto;
			gap: 12px;
			padding: 10px 12px;
		}
		.center {
			flex-direction: row-reverse;
		}
		.progress,
		.right {
			display: none;
		}
	}
</style>
