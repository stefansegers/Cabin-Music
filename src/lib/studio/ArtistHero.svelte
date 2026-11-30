<script lang="ts">
	// The big header behind an artist (artist page, Now Playing). Background, best first:
	//   wide photo (Plex art / TheAudioDB fanart) → a square photo or cover, blurred and enlarged →
	//   Plex's UltraBlur corner colours → plain. Fades into the page background at the bottom.
	import type { Snippet } from 'svelte';
	import type { ArtistInfo } from './artistInfo';
	import { studioPrefs } from '$lib/stores/studioPrefs.svelte';
	import StudioImg from './StudioImg.svelte';

	let {
		info,
		fallbackSquare = null,
		fill = false,
		children
	}: {
		info: ArtistInfo | null;
		fallbackSquare?: string | null;
		/** Fill the parent's height (Now Playing) instead of a fixed hero height. */
		fill?: boolean;
		children: Snippet;
	} = $props();

	const wide = $derived(studioPrefs.showHero ? (info?.heroArt ?? null) : null);
	const square = $derived(!wide && studioPrefs.showHero ? (info?.square ?? fallbackSquare) : null);
	const gradient = $derived.by(() => {
		const b = info?.blur;
		if (!b || wide || square) return '';
		return `radial-gradient(at 0% 0%, #${b.topLeft} 0, transparent 60%), radial-gradient(at 100% 0%, #${b.topRight} 0, transparent 60%), radial-gradient(at 0% 100%, #${b.bottomLeft} 0, transparent 60%), radial-gradient(at 100% 100%, #${b.bottomRight} 0, transparent 60%)`;
	});
</script>

<header class="hero" class:wide={!!wide && !fill} class:soft={!!square && !fill} class:fill>
	{#if wide}
		<div class="bg img"><StudioImg src={wide} w={1920} h={1080} /></div>
	{:else if square}
		<!-- A square photo made into a header: sharp on the right at full height, the same photo
		     enlarged and blurred filling the rest, blended at the seam. -->
		<div class="bg blurred"><StudioImg src={square} w={400} /></div>
		<div class="sharp"><StudioImg src={square} w={1000} /></div>
	{:else if gradient}
		<div class="bg grad" style="background: {gradient}"></div>
	{/if}
	<div class="fade"></div>
	<div class="body">{@render children()}</div>
</header>

<style>
	.hero {
		position: relative;
		display: flex;
		align-items: flex-end;
		overflow: hidden;
		overflow: clip; /* not even scrollable by focus/scrollIntoView (the blurred layer overhangs) */
		min-height: 360px;
	}
	.hero.wide {
		height: clamp(520px, 62vh, 680px);
	}
	.hero.soft {
		height: clamp(440px, 52vh, 560px);
	}
	.hero.fill {
		height: 100%;
		min-height: 520px;
	}
	.fill .img :global(img) {
		object-position: center 18%;
	}
	.bg {
		position: absolute;
		inset: 0;
	}
	.img :global(img) {
		object-position: center 22%;
	}
	/* Backdrop: the photo enlarged and blurred (colour and mood, not detail). The scale hides the
	   blur's soft edges. */
	.blurred {
		inset: 0;
		filter: blur(28px) saturate(1.15) brightness(0.75);
		transform: scale(1.15);
	}
	.blurred :global(img) {
		object-position: center 30%;
	}
	/* The photo itself, sharp, at the right, as tall as the band; its left edge melts into the
	   backdrop. */
	.sharp {
		position: absolute;
		top: 0;
		right: 0;
		bottom: 0;
		aspect-ratio: 1;
		max-width: 72%;
		-webkit-mask-image: linear-gradient(to right, transparent 0%, #000 38%);
		mask-image: linear-gradient(to right, transparent 0%, #000 38%);
	}
	.sharp :global(img) {
		object-position: center 25%;
	}
	.grad {
		opacity: 0.55;
	}
	.fade {
		position: absolute;
		inset: 0;
		background:
			linear-gradient(to bottom, rgba(11, 12, 15, 0) 0%, rgba(11, 12, 15, 0.3) 45%, #0b0c0f 100%),
			linear-gradient(to right, rgba(11, 12, 15, 0.6) 0%, rgba(11, 12, 15, 0) 60%);
	}
	.body {
		position: relative;
		width: 100%;
		display: flex;
		align-items: flex-end;
		gap: 28px;
		padding: 0 40px 32px;
	}
	@media (max-width: 699px) {
		.hero.wide {
			height: 420px;
		}
		.hero.soft {
			height: 380px;
		}
		.body {
			flex-direction: column;
			align-items: flex-start;
			gap: 14px;
			padding: 0 20px 24px;
		}
	}
</style>
