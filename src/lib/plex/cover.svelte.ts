// The cover of a track. Tracks don't always carry thumb/parentThumb: those that come from Plex's
// /nearest (song radio, "songs that mix well") only have an Image list and the album's ratingKey —
// and that Image's coverPoster can be the ARTIST's photo, not the album's. So:
//   coverOf(t)    — what the track itself says, only when it really is the album's cover (sync)
//   trackCover(t) — coverOf, else the album's own thumb, fetched once per album. Reactive: returns
//                   undefined while looking (redraws when it arrives), null when Plex has none.
//                   Use this where a cover is drawn.

import type { Metadata } from './types';
import { getMetadata } from './library';

export function coverOf(t: Metadata | null | undefined): string | null {
	if (!t) return null;
	if (t.parentThumb) return t.parentThumb;
	if (t.thumb) return t.thumb;
	const img = (t as Metadata & { Image?: { type?: string; url?: string }[] }).Image;
	const poster = Array.isArray(img) ? img.find((i) => i?.type === 'coverPoster' && i.url)?.url : undefined;
	// Only if it is the album's own picture (/library/metadata/<album>/thumb/…).
	if (poster && t.parentRatingKey && poster.includes(`/metadata/${t.parentRatingKey}/`)) return poster;
	return null;
}

const albumThumbs = $state<Record<string, string | null>>({});
const asked = new Set<string>();

function albumThumb(t: Metadata): string | null | undefined {
	const k = t.parentRatingKey;
	if (!k) return null;
	if (k in albumThumbs) return albumThumbs[k];
	if (!asked.has(k)) {
		asked.add(k);
		getMetadata(k)
			.then((m) => {
				// An album without art of its own gets its artist's picture from Plex
				// (/library/metadata/<artist>/thumb): that is not a cover.
				const th = m?.thumb ?? null;
				albumThumbs[k] = th && th.includes(`/metadata/${k}/`) ? th : null;
			})
			.catch(() => asked.delete(k)); // try again next time it's drawn
	}
	return undefined;
}

export function trackCover(t: Metadata | null | undefined): string | null | undefined {
	if (!t) return null;
	return coverOf(t) ?? albumThumb(t);
}
