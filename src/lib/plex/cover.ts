// The cover of a track. Tracks don't always carry thumb/parentThumb: those that come from Plex's
// /nearest (song radio, "songs that mix well") only have an Image list and the album's ratingKey.
// Fall back to their coverPoster image (a versioned thumb path the transcoder accepts). The bare
// /library/metadata/<album>/thumb is NOT one (404): pages that need more fetch the album itself.

import type { Metadata } from './types';

export function coverOf(t: Metadata | null | undefined): string | null {
	if (!t) return null;
	if (t.parentThumb) return t.parentThumb;
	if (t.thumb) return t.thumb;
	const img = (t as Metadata & { Image?: { type?: string; url?: string }[] }).Image;
	const poster = Array.isArray(img) ? img.find((i) => i?.type === 'coverPoster' && i.url)?.url : undefined;
	return poster ?? null;
}
