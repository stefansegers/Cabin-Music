// The artist of a TRACK. On compilations Plex's grandparentTitle is the album artist ("Various
// Artists"); the track's own artist is in originalTitle. Album-level views keep the album artist.

import type { Metadata } from './types';

/** Who performs this track: its own artist, else the album artist. */
export function trackArtist(t: Metadata | null | undefined): string {
	return t?.originalTitle || t?.grandparentTitle || '';
}

/** Artist page for this track's artist. Plex only gives a key for the album artist, so on a
 *  compilation (track artist ≠ album artist) there is no page to link to: null. */
export function trackArtistHref(t: Metadata | null | undefined): string | null {
	if (!t?.grandparentRatingKey) return null;
	if (t.originalTitle && t.originalTitle !== t.grandparentTitle) return null;
	return `/artist/${t.grandparentRatingKey}`;
}
