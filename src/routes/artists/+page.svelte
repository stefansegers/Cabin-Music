<script lang="ts">
	import { activeSection } from '$lib/stores/library.svelte';
	import { getAll, TYPE } from '$lib/plex/library';
	import VirtualGrid from '$lib/components/VirtualGrid.svelte';
	import ListFilter from '$lib/components/ListFilter.svelte';
	import { listFilter } from '$lib/stores/listFilter.svelte';
	import type { PageResult } from '$lib/plex/types';

	const section = $derived(activeSection());

	function makeLoad(sectionId: string, title: string) {
		return (start: number, size: number): Promise<PageResult> =>
			getAll(sectionId, { type: TYPE.artist, start, size, sort: 'titleSort:asc', title });
	}
</script>

<section class="page">
	<h1>Artists</h1>
	<ListFilter bind:value={listFilter.artists} placeholder="Filter" />
	{#if section}
		{#key `${section.key}|${listFilter.artists}`}
			<VirtualGrid load={makeLoad(section.key, listFilter.artists)} />
		{/key}
	{/if}
</section>
