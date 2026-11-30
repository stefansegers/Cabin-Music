// Extra info sources for the Studio artist pages. Plex is the base (artistInfo.ts); a source here
// only fills what is still empty, so a slow or failing source never blanks Plex.
//
//  - ext: the Worker's /ext/artist route (worker/extinfo.ts) → TheAudioDB (wide fanart, portrait,
//    Dutch/English bio) and Deezer (square photo). Keys, if any, live in the Worker as secrets.
//  - Planned: Discogs (credits, labels), fanart.tv (more HD backgrounds by MusicBrainz id).

import type { ArtistInfo } from './artistInfo';
import { bioFilter } from './bioLang';

export interface InfoSource {
	/** Return only the fields this source knows, plus which services answered. */
	artist(info: ArtistInfo, signal?: AbortSignal): Promise<(Partial<ArtistInfo> & { from?: string[] }) | null>;
}

interface ExtArtist {
	wide: string[];
	thumb: string | null;
	deezer: string | null;
	bioNL: string | null;
	bioEN: string | null;
	sources: string[];
	discogs?: {
		url: string;
		image: string | null;
		bio: string | null;
		realname: string | null;
		aliases: string[];
		members: string[];
	} | null;
}

const extCache = new Map<string, Promise<ExtArtist | null>>();

/** The Worker route only exists in the deployed app (and `wrangler dev`), not under `vite dev`. */
const extSource: InfoSource = {
	async artist(info, signal) {
		if (!import.meta.env.PROD || !info.name) return null;
		const q = new URLSearchParams({ name: info.name });
		if (info.mbid) q.set('mbid', info.mbid);
		const k = q.toString();
		let p = extCache.get(k);
		if (!p) {
			p = fetch(`/ext/artist?${k}`, { signal })
				.then((r) => (r.ok ? (r.json() as Promise<ExtArtist>) : null))
				.catch(() => null);
			extCache.set(k, p);
			p.then((v) => v || extCache.delete(k)); // retry misses caused by errors next time
		}
		const x = await p;
		if (!x) return null;
		const dg = x.discogs ?? null;
		return {
			heroArt: x.wide[0] ?? null,
			avatar: x.thumb ?? x.deezer ?? dg?.image ?? null,
			square: x.deezer ?? x.thumb ?? dg?.image ?? null,
			// Dutch bio wins over Plex's English one; then TheAudioDB's English, then Discogs' profile.
			// Each only when it really is Dutch or English: sources mislabel French text as English.
			bio: [x.bioNL, ...(info.bio ? [] : [x.bioEN, dg?.bio])].map(bioFilter).find(Boolean) || undefined,
			realname: dg?.realname ?? null,
			aliases: dg?.aliases ?? [],
			members: dg?.members ?? [],
			links: (dg?.url ? { Discogs: dg.url } : {}) as Record<string, string>,
			from: x.sources
		};
	}
};

export const SOURCES: InfoSource[] = [extSource];

/** Fill the gaps in `base` from the sources. */
export async function enrichArtist(base: ArtistInfo, signal?: AbortSignal): Promise<ArtistInfo> {
	let info = base;
	for (const src of SOURCES) {
		try {
			const add = await src.artist(info, signal);
			if (!add) continue;
			const m: ArtistInfo = { ...info };
			let used = false;
			if (!m.heroArt && add.heroArt) ((m.heroArt = add.heroArt), (used = true));
			if (!m.avatar && add.avatar) ((m.avatar = add.avatar), (used = true));
			// A real photo beats a Plex album cover for the blurred fallback.
			if (add.square && !info.artist.thumb) ((m.square = add.square), (used = true));
			if (add.bio) ((m.bio = add.bio), (used = true)); // a Dutch bio, or English when Plex had none
			if (add.credits?.length) ((m.credits = [...m.credits, ...add.credits]), (used = true));
			if (add.realname && !m.realname) ((m.realname = add.realname), (used = true));
			if (add.aliases?.length && !m.aliases.length) ((m.aliases = add.aliases), (used = true));
			if (add.members?.length && !m.members.length) ((m.members = add.members), (used = true));
			if (add.links) m.links = { ...m.links, ...add.links };
			// Credit the outside services only when something of theirs is shown.
			if (used && add.from?.length) m.sources = [...m.sources, ...add.from.filter((s) => !m.sources.includes(s))];
			info = m;
		} catch {
			/* a source failing never breaks the page */
		}
	}
	return info;
}
