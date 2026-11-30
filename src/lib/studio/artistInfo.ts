// Artist and album info for the Studio look. Everything comes from Plex today; other sources
// (Discogs for credits/labels, fanart.tv for HD backgrounds) plug in later as an InfoSource —
// see sources.ts. Their API keys must live in the Worker (wrangler secret), never in this repo.

import { serverFetch } from '$lib/plex/media';
import { bioFilter } from './bioLang';
import { getMetadata, getArtistAlbums, TYPE } from '$lib/plex/library';
import type { Metadata } from '$lib/plex/types';
import { enrichArtist } from './sources';

/* eslint-disable @typescript-eslint/no-explicit-any */

type Tag = { tag: string };
const tags = (v: unknown): string[] =>
	Array.isArray(v) ? (v as Tag[]).map((t) => t?.tag).filter((t): t is string => !!t) : [];

export interface Credit {
	role: string;
	name: string;
	href?: string;
}
export interface Fact {
	label: string;
	value: string;
}

export interface ArtistInfo {
	/** Plex artist (or a stub with only a title when the artist isn't in the library). */
	artist: Metadata;
	name: string;
	/** MusicBrainz id from Plex's Guid list, for exact lookups elsewhere. */
	mbid: string | null;
	/** Wide background image (Plex `art` path or an absolute URL from another source). */
	heroArt: string | null;
	/** A square photo/cover to show blurred when there is no wide image. */
	square: string | null;
	/** Round portrait. */
	avatar: string | null;
	/** Four corner colours (hex, no #) for a gradient when there is no image at all. */
	blur: { topLeft: string; topRight: string; bottomLeft: string; bottomRight: string } | null;
	bio: string;
	genres: string[];
	styles: string[];
	country: string | null;
	similarNames: string[];
	credits: Credit[];
	/** Where the about-text, facts and images come from, shown small under the About block. */
	sources: string[];
	/** Links per source (e.g. the Discogs artist page), for the source line. */
	links: Record<string, string>;
	realname: string | null;
	aliases: string[];
	members: string[];
}

/** Plex image transcoder only does Plex paths; other sources give absolute URLs. */
export const isAbsolute = (p: string | null | undefined): boolean => !!p && /^https?:\/\//.test(p);

function mbidOf(m: any): string | null {
	const g = (Array.isArray(m?.Guid) ? m.Guid : []).find((x: any) => /^mbid:\/\//.test(x?.id ?? ''));
	return g ? String(g.id).slice('mbid://'.length) : null;
}

function fromPlex(m: any): ArtistInfo {
	const bio = bioFilter(m.summary); // only its Dutch and English paragraphs (bioLang.ts)
	return {
		artist: m,
		name: m.title ?? '',
		mbid: mbidOf(m),
		heroArt: m.art ?? null,
		square: m.thumb ?? null,
		avatar: m.thumb ?? null,
		blur: m.UltraBlurColors ?? null,
		bio,
		genres: tags(m.Genre),
		styles: tags(m.Style),
		country: tags(m.Country)[0] ?? null,
		similarNames: tags(m.Similar),
		credits: [],
		sources: bio || m.Country || m.Similar ? ['Plex'] : [],
		links: {},
		realname: null,
		aliases: [],
		members: []
	};
}

export async function getArtistInfo(key: string, signal?: AbortSignal): Promise<ArtistInfo | null> {
	const m = (await getMetadata(key, signal)) as any;
	if (!m) return null;
	return enrichArtist(fromPlex(m), signal);
}

/** Info for an artist known only by name (a compilation track's own artist that has no Plex page). */
export async function getArtistInfoByName(name: string, signal?: AbortSignal): Promise<ArtistInfo> {
	return enrichArtist(fromPlex({ ratingKey: '', type: 'artist', title: name }), signal);
}

/** Lowercased title without bracketed suffixes: "In the Air Tonight (2015 Remaster)" → "in the air tonight". */
function songKey(t: Metadata): string {
	return t.title
		.toLowerCase()
		.replace(/\s*[([].*?[)\]]\s*/g, ' ')
		.replace(/\s+/g, ' ')
		.trim();
}

const NOT_STUDIO = /\blive\b|hits|singles|greatest|best of|collection|compilation|anthology|essential|vinylrip|\bin concert\b/i;

/** Pick one version per song: prefer a studio album over live/best-of, then the most played. */
function dedupeSongs(list: Metadata[]): Metadata[] {
	const groups = new Map<string, Metadata[]>();
	for (const t of list) {
		const k = songKey(t);
		if (!k) continue;
		(groups.get(k) ?? groups.set(k, []).get(k)!).push(t);
	}
	const score = (t: Metadata) => (NOT_STUDIO.test(t.parentTitle ?? '') ? 0 : 1000) + (t.viewCount ?? 0);
	// Map keeps first-seen order = popularity order.
	return [...groups.values()].map((g) => g.slice().sort((a, b) => score(b) - score(a))[0]);
}

/**
 * The artist's popular songs: Plex's "Most Popular Tracks" hub (sorted by ratingCount, a global
 * popularity count from Plex's online metadata), one version per song. Falls back to the artist's
 * most played tracks in this library.
 */
export async function getPopularTracks(
	artistKey: string,
	sectionId: string | undefined,
	count = 5,
	signal?: AbortSignal
): Promise<Metadata[]> {
	let list: Metadata[] = [];
	try {
		const data = await serverFetch<any>(`/hubs/metadata/${artistKey}`, { query: { count: 40 }, signal });
		const hub = (data?.MediaContainer?.Hub ?? []).find((h: any) => h.hubIdentifier === 'artist.mostpopulartracks');
		list = hub?.Metadata ?? [];
	} catch {
		/* fall back below */
	}
	let songs = dedupeSongs(list);
	if (songs.length < count && sectionId) {
		const data = await serverFetch<any>(`/library/sections/${sectionId}/all`, {
			query: {
				type: TYPE.track,
				'artist.id': artistKey,
				sort: 'viewCount:desc,ratingCount:desc',
				'X-Plex-Container-Start': 0,
				'X-Plex-Container-Size': 60
			},
			signal
		});
		songs = dedupeSongs([...songs, ...(data?.MediaContainer?.Metadata ?? [])]);
	}
	// Hub items may come without Media/Part (needed to direct-play): fetch those few in full.
	const top = songs.slice(0, count);
	const full = await pool(top, (t) => (t.Media?.[0]?.Part?.[0]?.key ? Promise.resolve(t) : getMetadata(t.ratingKey, signal)));
	return top.map((t, i) => ({ ...t, ...(full[i] ?? {}), viewCount: full[i]?.viewCount ?? t.viewCount }));
}

/** Tracks to play for "Afspelen" on an artist: best-known songs first, one version each. */
export async function getArtistPlayTracks(artistKey: string, sectionId: string, signal?: AbortSignal): Promise<Metadata[]> {
	const data = await serverFetch<any>(`/library/sections/${sectionId}/all`, {
		query: {
			type: TYPE.track,
			'artist.id': artistKey,
			sort: 'ratingCount:desc,viewCount:desc',
			'X-Plex-Container-Start': 0,
			'X-Plex-Container-Size': 300
		},
		signal
	});
	return dedupeSongs(data?.MediaContainer?.Metadata ?? []);
}

/** Run `fn` over `items` with at most `n` in flight (Plex dislikes big bursts). */
export async function pool<T, R>(items: T[], fn: (t: T) => Promise<R>, n = 4): Promise<(R | null)[]> {
	const out: (R | null)[] = new Array(items.length).fill(null);
	let i = 0;
	await Promise.all(
		Array.from({ length: Math.min(n, items.length) }, async () => {
			while (i < items.length) {
				const j = i++;
				try {
					out[j] = await fn(items[j]);
				} catch {
					out[j] = null;
				}
			}
		})
	);
	return out;
}

/** Similar artists (Plex `Similar` names) that are in this library, so they can be opened. */
export async function getSimilarInLibrary(
	names: string[],
	sectionId: string,
	max = 8,
	signal?: AbortSignal
): Promise<Metadata[]> {
	const found = await pool(names.slice(0, 18), async (name) => {
		if (signal?.aborted) return null;
		const data = await serverFetch<any>(`/library/sections/${sectionId}/all`, {
			query: { type: TYPE.artist, title: name, 'X-Plex-Container-Start': 0, 'X-Plex-Container-Size': 5 },
			signal
		});
		const hits: Metadata[] = data?.MediaContainer?.Metadata ?? [];
		return hits.find((h) => h.title.toLowerCase() === name.toLowerCase()) ?? null;
	});
	return found.filter((m): m is Metadata => !!m).slice(0, max);
}

/** The artist's releases, without the blank-title entries Plex sometimes keeps. */
export async function getDiscography(artistKey: string, sectionId: string, signal?: AbortSignal): Promise<Metadata[]> {
	const res = await getArtistAlbums(sectionId, artistKey, { size: 300, sort: 'year:desc' }, signal);
	return res.items.filter((a) => a.title?.trim());
}

export interface ReleaseExtra {
	format: string | null; // Album / Single / EP / Compilation … (Plex `Format`, full metadata only)
	styles: string[];
}

/** Full metadata per release, for the type (Format) and styles. Only on full metadata, so one call
 *  per album — pooled, capped, filled in after the page has rendered. */
export async function getReleaseExtras(
	albums: Metadata[],
	signal?: AbortSignal,
	cap = 60
): Promise<Map<string, ReleaseExtra>> {
	const out = new Map<string, ReleaseExtra>();
	const list = albums.slice(0, cap);
	const full = await pool(list, (a) => (signal?.aborted ? Promise.resolve(null) : getMetadata(a.ratingKey, signal)));
	full.forEach((m: any, i) => {
		if (!m) return;
		out.set(list[i].ratingKey, { format: tags(m.Format)[0] ?? null, styles: tags(m.Style) });
	});
	return out;
}

/** Dutch label for Plex's Format tag. */
export function formatLabel(f: string | null | undefined): string {
	if (!f) return '';
	const map: Record<string, string> = {
		album: 'Album',
		single: 'Single',
		ep: 'EP',
		compilation: 'Compilatie',
		live: 'Live',
		soundtrack: 'Soundtrack',
		remix: 'Remix',
		demo: 'Demo',
		mixtape: 'Mixtape',
		'dj mix': 'DJ-mix'
	};
	return map[f.toLowerCase()] ?? f;
}
