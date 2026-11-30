<script lang="ts">
	// Now Playing as a page. Studio has its own; the Tesla look keeps its full-screen overlay, so
	// this route just opens that and goes Home.
	import { onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import { look } from '$lib/stores/look.svelte';
	import { player } from '$lib/stores/player.svelte';
	import StudioNowPlaying from '$lib/studio/StudioNowPlaying.svelte';

	onMount(() => {
		if (look.resolved !== 'studio') {
			player.expanded = true;
			void goto('/', { replaceState: true });
		}
	});
</script>

{#if look.resolved === 'studio'}
	<StudioNowPlaying />
{/if}
