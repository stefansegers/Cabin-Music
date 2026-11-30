<script lang="ts">
	import { player, currentTrack, toggle, next, prev, seek, toggleExpanded } from '$lib/stores/player.svelte';
	import Art from './Art.svelte';
	import { trackCover } from '$lib/plex/cover.svelte';
	import { trackArtist, trackArtistHref } from '$lib/plex/artist';
	import Icon from './Icon.svelte';
	import Seekbar from './Seekbar.svelte';
	import NowPlaying from './NowPlaying.svelte';

	const track = $derived(currentTrack());
	const artThumb = $derived(trackCover(track) ?? track?.grandparentThumb ?? null); // artist photo as last resort
	const artistName = $derived(trackArtist(track) || track?.parentTitle || '');
	const artistHref = $derived(trackArtistHref(track));

	function collapse() {
		player.expanded = false;
	}

	// Phone: the whole mini player opens Now Playing (like Apple Music), except Play / Next. The
	// artist link is click-through there (see CSS), so tapping the name opens the player too.
	function barTap(e: MouseEvent) {
		if (!matchMedia('(max-width: 699px)').matches) return;
		if ((e.target as Element).closest('.controls')) return;
		if ((e.target as Element).closest('.art, .title')) return; // these already toggle
		toggleExpanded();
	}
</script>

{#if track}
	<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
	<div class="bar" onclick={barTap}>
		<div class="meta">
			<button class="art" onclick={toggleExpanded} aria-label="Open now playing">
				<Art thumb={artThumb} w={140} />
			</button>
			<div class="txt">
				<button class="title" onclick={toggleExpanded}>{track.title}</button>
				{#if artistHref}
					<a class="artist" href={artistHref} onclick={collapse}>{artistName}</a>
				{:else}
					<span class="artist">{artistName}</span>
				{/if}
			</div>
		</div>

		<div class="controls">
			<button class="ctl" onclick={prev} aria-label="Previous"><Icon name="prev" size={26} /></button>
			<button class="play" onclick={toggle} aria-label={player.playing ? 'Pause' : 'Play'}>
				<Icon name={player.playing ? 'pause' : 'play'} size={30} />
			</button>
			<button class="ctl" onclick={() => next()} aria-label="Next"><Icon name="next" size={26} /></button>
		</div>

		<div class="seek">
			<Seekbar current={player.currentTime} duration={player.duration} onseek={seek} />
		</div>
		<!-- Phone: a thin progress line instead of the seekbar (seeking lives in Now Playing). -->
		<div class="progress" aria-hidden="true">
			<div style="width: {player.duration ? (player.currentTime / player.duration) * 100 : 0}%"></div>
		</div>
	</div>

	{#if player.expanded}
		<NowPlaying />
	{/if}
{/if}

<style>
	.bar {
		flex: 0 0 auto;
		display: flex;
		align-items: center;
		gap: 1.5rem;
		padding: 0.875rem 1.5rem;
		background: var(--bg-elevated);
		border-top: 1px solid var(--border);
	}
	.meta {
		flex: 1 1 0;
		min-width: 0;
		max-width: 22.5rem;
		display: flex;
		align-items: center;
		gap: 0.85rem;
	}
	.art {
		flex: 0 0 auto;
		width: 4rem;
		height: 4rem;
		border-radius: 0.5rem;
		overflow: hidden;
		background: var(--surface);
		padding: 0;
	}
	.txt {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: 2px;
		min-width: 0;
	}
	.title {
		display: block;
		padding: 0;
		max-width: 100%;
		font-weight: 600;
		color: var(--text);
		text-align: left;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.artist {
		display: block;
		max-width: 100%;
		font-size: 0.9rem;
		color: var(--text-dim);
		text-decoration: none;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.controls {
		flex: 0 0 auto;
		display: flex;
		align-items: center;
		gap: 0.75rem;
	}
	.ctl {
		display: grid;
		place-items: center;
		width: 4.5rem;
		height: 4.5rem;
		border-radius: 50%;
		color: var(--text);
	}
	.play {
		display: grid;
		place-items: center;
		width: 6rem;
		height: 6rem;
		border-radius: 50%;
		background: var(--accent);
		color: #fff;
	}
	.seek {
		flex: 1 1 0;
		min-width: 7.5rem;
	}
	.progress {
		display: none;
	}

	/* Phone (portrait): a compact mini player above the tab bar — art, title, play, next. */
	@media (max-width: 699px) {
		.bar {
			order: 2;
			position: relative;
			gap: 0.5rem;
			padding: 0.5rem 0.5rem 0.5rem 0.75rem;
			padding-left: max(0.75rem, env(safe-area-inset-left));
			padding-right: max(0.5rem, env(safe-area-inset-right));
		}
		.meta {
			max-width: none;
			gap: 0.7rem;
		}
		.art {
			width: 3rem;
			height: 3rem;
			border-radius: 0.4rem;
		}
		.title {
			font-size: 0.95rem;
		}
		.artist {
			font-size: 0.82rem;
		}
		.controls {
			gap: 0;
		}
		.controls .ctl:first-child,
		.seek {
			display: none;
		}
		.ctl,
		.play {
			width: 3rem;
			height: 3rem;
		}
		.play {
			background: none;
			color: var(--text);
		}
		.bar {
			cursor: pointer;
		}
		.artist {
			pointer-events: none;
		}
		.progress {
			display: block;
			position: absolute;
			left: 0;
			right: 0;
			top: -1px;
			height: 2px;
			background: var(--slider-track);
		}
		.progress div {
			height: 100%;
			background: var(--accent);
		}
	}
</style>
