// Extra info sources for the Studio artist page. Plex is the base (artistInfo.ts); a source here
// only fills what is still empty (or adds credits), so a slow or failing source never blanks Plex.
//
// Planned (not built yet):
//  - Discogs: credits ("Producer Hugh Padgham") and labels. Needs a personal token.
//  - fanart.tv: HD artist backgrounds (heroArt) by MusicBrainz id — Plex's `Guid` carries
//    "mbid://…" for matched artists.
// Both keys go in the Worker as secrets (`wrangler secret put DISCOGS_TOKEN` / `FANART_KEY`) behind
// a same-origin route (like /img), never in this repo and never in the browser.

import type { ArtistInfo } from './artistInfo';

export interface InfoSource {
	/** Shown in the source line under the About block when it contributed something. */
	label: string;
	/** Return only the fields this source knows. */
	artist(info: ArtistInfo, signal?: AbortSignal): Promise<Partial<ArtistInfo> | null>;
}

/** Registered sources, in priority order. Empty for now: Plex alone. */
export const SOURCES: InfoSource[] = [];

export async function enrichArtist(base: ArtistInfo, signal?: AbortSignal): Promise<ArtistInfo> {
	let info = base;
	for (const src of SOURCES) {
		try {
			const add = await src.artist(info, signal);
			if (!add) continue;
			const merged: ArtistInfo = { ...info };
			let used = false;
			if (!info.heroArt && add.heroArt) ((merged.heroArt = add.heroArt), (used = true));
			if (!info.bio && add.bio) ((merged.bio = add.bio), (used = true));
			if (!info.country && add.country) ((merged.country = add.country), (used = true));
			if (add.credits?.length) ((merged.credits = [...info.credits, ...add.credits]), (used = true));
			if (used) merged.sources = [...info.sources, src.label];
			info = merged;
		} catch {
			/* a source failing never breaks the page */
		}
	}
	return info;
}
