<script lang="ts">
	// "Bron: Plex, TheAudioDB, Deezer" — outside services link back (TheAudioDB's terms ask for it).
	let { list }: { list: string[] } = $props();
	const URLS: Record<string, string> = {
		TheAudioDB: 'https://www.theaudiodb.com',
		Deezer: 'https://www.deezer.com'
	};
</script>

Bron:
{#each list as s, i (s)}{#if URLS[s]}<a href={URLS[s]} target="_blank" rel="noopener noreferrer">{s}</a>{:else}{s}{/if}{i < list.length - 1 ? ', ' : ''}{/each}

<style>
	a {
		color: inherit;
		text-decoration: underline;
		text-underline-offset: 2px;
	}
	a:hover {
		color: var(--st-text);
	}
</style>
