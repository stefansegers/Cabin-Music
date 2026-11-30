<script lang="ts">
	// "Bron: Plex, TheAudioDB, Deezer, Discogs" — outside services link back (their terms ask for it).
	let { list, links = {} }: { list: string[]; links?: Record<string, string> } = $props();
	const HOME: Record<string, string> = {
		TheAudioDB: 'https://www.theaudiodb.com',
		Deezer: 'https://www.deezer.com',
		Discogs: 'https://www.discogs.com',
		'fanart.tv': 'https://fanart.tv'
	};
	const URLS = $derived({ ...HOME, ...links });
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
