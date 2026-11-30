// Album covers from outside Plex (the Worker's /ext/cover: Deezer, then Discogs) for tracks whose
// album has no art in Plex. Call extCover(track) where a cover is drawn: it answers from memory, or
// starts one lookup and returns null until the answer arrives (the reactive map then redraws).

import type { Metadata } from '$lib/plex/types';
import { trackArtist } from '$lib/plex/artist';
import { trackCover } from '$lib/plex/cover.svelte';

const covers = $state<Record<string, string | null>>({});
const asked = new Set<string>();

export function extCover(t: Metadata | null | undefined): string | null {
	// The route only exists in the deployed app (and `wrangler dev`).
	if (!t || !import.meta.env.PROD) return null;
	const artist = trackArtist(t);
	if (!artist || !t.title) return null;
	const key = `${artist}\u0000${t.title}\u0000${t.parentTitle ?? ''}`;
	if (key in covers) return covers[key];
	if (!asked.has(key)) {
		asked.add(key);
		const q = new URLSearchParams({ artist, title: t.title });
		if (t.parentTitle) q.set('album', t.parentTitle);
		fetch(`/ext/cover?${q}`)
			.then((r) => (r.ok ? r.json() : null))
			.then((x) => {
				covers[key] = typeof x?.cover === 'string' ? x.cover : null;
			})
			.catch(() => {
				asked.delete(key); // network hiccup: try again next time it's drawn
			});
	}
	return null;
}

/** Studio's cover for a track: Plex (track, then its album); only when Plex surely has none, an
 *  outside cover. null while still looking. */
export function studioCover(t: Metadata | null | undefined): string | null {
	const c = trackCover(t);
	if (c === null) return extCover(t);
	return c ?? null;
}
