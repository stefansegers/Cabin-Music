<script lang="ts">
	// Tesla and Studio each have their own artist page; the Uiterlijk setting picks one.
	import { look } from '$lib/stores/look.svelte';
	import TeslaPage from '$lib/tesla/ArtistPage.svelte';
	import StudioPage from '$lib/studio/StudioArtist.svelte';
</script>

{#if look.resolved === 'studio'}
	<StudioPage />
{:else}
	<TeslaPage />
{/if}
