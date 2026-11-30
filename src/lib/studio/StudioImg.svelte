<script lang="ts">
	// An image from Plex (path → the shared <Art> with its transcoder + fallbacks) or from another
	// source (absolute https URL → loaded as is). Hides itself if an outside image fails.
	import Art from '$lib/components/Art.svelte';
	import { isAbsolute } from './artistInfo';

	let { src, w, h = w, alt = '' }: { src: string | null | undefined; w: number; h?: number; alt?: string } = $props();
	let failed = $state(false);
	$effect(() => {
		void src;
		failed = false;
	});
</script>

{#if isAbsolute(src)}
	{#if !failed}
		<img {src} {alt} loading="lazy" decoding="async" referrerpolicy="no-referrer" onerror={() => (failed = true)} />
	{/if}
{:else}
	<Art thumb={src} {w} {h} {alt} />
{/if}

<style>
	img {
		width: 100%;
		height: 100%;
		object-fit: cover;
		display: block;
	}
</style>
