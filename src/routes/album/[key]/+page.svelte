<script lang="ts">
	// Tesla and Studio each have their own album page; the Uiterlijk setting picks one.
	import { look } from '$lib/stores/look.svelte';
	import TeslaPage from '$lib/tesla/AlbumPage.svelte';
	import StudioPage from '$lib/studio/StudioAlbum.svelte';
</script>

{#if look.resolved === 'studio'}
	<StudioPage />
{:else}
	<TeslaPage />
{/if}
