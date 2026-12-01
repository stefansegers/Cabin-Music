#!/usr/bin/env node
// Daily artist index for the Studio look (launchd, 9:00 — see nl.stefansegers.cabin-artistindex.plist).
//
// Keeps the artist store on Cloudflare KV (ext:artists:0..15, what /ext/artist answers from) in step
// with the Plex library, from this Mac — Discogs rate-limits Cloudflare's shared egress, not us:
//
//  1. New artists (not stored yet): asked at TheAudioDB, Deezer, fanart.tv and Discogs (the same
//     lookup as the Worker: worker/extinfo.ts) and stored.
//  2. Artists without a MusicBrainz id in Plex get one, carefully — no id beats a wrong one:
//       a. via Discogs: the Discogs artist page we already matched → MusicBrainz's link to it;
//       b. else by name (the main artist only: "A feat. B" → "A") and only when one of that artist's
//          albums in Plex is also among the candidate's releases on MusicBrainz.
//  3. Artists stored without a wide photo, now with an id: fanart.tv (and TheAudioDB by id) again.
//
// Attempts that found nothing are remembered (~/Library/Application Support/cabin-music/
// artistindex-state.json) and only retried after RETRY_DAYS, so a daily run is short.
//
//   node scripts/artistindex.mjs [--dry-run] [--limit N] [--only "Artist name"]
//
// Keys come from .dev.vars (gitignored): DISCOGS_TOKEN, FANART_KEY, optional AUDIODB_KEY.
// The Plex token is read from this Mac's Plex Media Server preferences, never printed.

import { promises as fs, readFileSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync, execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import {
	BUCKETS,
	bucketKey,
	cleanEntry,
	lookupArtist,
	mainArtist,
	norm,
	fanart,
	audioDb
} from '../worker/extinfo.ts';

const run = promisify(execFile);
const args = process.argv.slice(2);
const opt = (name, def) => {
	const i = args.indexOf(name);
	return i >= 0 ? args[i + 1] : def;
};
const DRY = args.includes('--dry-run');
const LIMIT = Number(opt('--limit', '0')) || Infinity;
const ONLY = opt('--only', '');
const PLEX = opt('--plex', 'http://127.0.0.1:32400');
const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const STATE_DIR = path.join(os.homedir(), 'Library', 'Application Support', 'cabin-music');
const STATE = path.join(STATE_DIR, 'artistindex-state.json');
const RETRY_DAYS = 45;
const LOOKUP_PACE_MS = 3300; // TheAudioDB 30/min, Discogs 60/min
const MB_PACE_MS = 1100; // MusicBrainz: 1 request/second
const MB_UA = 'Teslaplex/1.0 ( https://teslaplex.stefansegers.nl )';
const FLUSH_EVERY = 300;
const SKIP = /^(various( artists)?|va|v\.a\.|verschillende artiesten|diverse artiesten|unknown artist)$/i;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log(new Date().toISOString().slice(0, 19), ...a);

// --- config ---------------------------------------------------------------------------------------

function devVars() {
	const env = {};
	try {
		for (const line of readFileSync(path.join(REPO, '.dev.vars'), 'utf8').split('\n')) {
			const m = line.match(/^\s*([A-Z_]+)\s*=\s*(.*?)\s*$/);
			if (m) env[m[1]] = m[2].replace(/^["']|["']$/g, '');
		}
	} catch {
		/* none: only keyless sources */
	}
	return { AUDIODB_KEY: env.AUDIODB_KEY, DISCOGS_TOKEN: env.DISCOGS_TOKEN, FANART_KEY: env.FANART_KEY };
}

function plexToken() {
	return execFileSync('defaults', ['read', 'com.plexapp.plexmediaserver', 'PlexOnlineToken'], { encoding: 'utf8' }).trim();
}

// --- Plex -----------------------------------------------------------------------------------------

let TOKEN = '';
async function plex(p, q = {}) {
	const u = new URL(PLEX + p);
	for (const [k, v] of Object.entries(q)) u.searchParams.set(k, String(v));
	const res = await fetch(u, { headers: { Accept: 'application/json', 'X-Plex-Token': TOKEN } });
	if (!res.ok) throw new Error(`Plex ${p}: HTTP ${res.status}`);
	return (await res.json())?.MediaContainer ?? {};
}

async function plexArtists() {
	const secs = ((await plex('/library/sections')).Directory ?? []).filter(
		(d) => d.type === 'artist' && !/audiobook|luisterboek/i.test(d.title)
	);
	const seen = new Set();
	const out = [];
	for (const s of secs) {
		for (let start = 0; ; start += 1000) {
			const c = await plex(`/library/sections/${s.key}/all`, {
				type: 8,
				includeGuids: 1,
				sort: 'titleSort:asc',
				'X-Plex-Container-Start': start,
				'X-Plex-Container-Size': 1000
			});
			const items = c.Metadata ?? [];
			for (const a of items) {
				const name = String(a.title ?? '').trim();
				const k = norm(name);
				if (!name || SKIP.test(name) || seen.has(k)) continue;
				seen.add(k);
				const g = (a.Guid ?? []).find((x) => /^mbid:\/\//.test(x?.id ?? ''));
				out.push({ key: String(a.ratingKey), name, mbid: g ? String(g.id).slice(7).toLowerCase() : null });
			}
			if (items.length < 1000) break;
		}
	}
	return out;
}

/** "Bad Blood (Original Mix)" → "Bad Blood": the part MusicBrainz titles share. */
const baseTitle = (t) => t.replace(/\s*[([].*$/, '').trim();

async function trackTitles(key) {
	const c = await plex(`/library/metadata/${key}/allLeaves`, { 'X-Plex-Container-Start': 0, 'X-Plex-Container-Size': 40 }).catch(() => ({}));
	const out = [];
	for (const m of c.Metadata ?? []) {
		const t = String(m.title ?? '');
		out.push(t, baseTitle(t));
	}
	return [...new Set(out.filter(Boolean))];
}

async function albumTitles(key) {
	const c = await plex(`/library/metadata/${key}/children`).catch(() => ({}));
	return (c.Metadata ?? []).map((m) => String(m.title ?? '')).filter(Boolean);
}

// --- KV (through wrangler, like keyindex.mjs) ------------------------------------------------------

async function wrangler(argv) {
	const { stdout } = await run('npx', ['wrangler', ...argv], { cwd: REPO, maxBuffer: 256 * 1024 * 1024 });
	return stdout;
}

async function readBucket(b) {
	try {
		const t = await wrangler(['kv', 'key', 'get', b, '--binding', 'CABIN_KV', '--remote', '--text']);
		const v = JSON.parse(t);
		return v && typeof v === 'object' ? v : {};
	} catch {
		return {}; // missing key
	}
}

/** Write changed entries: re-read each bucket first (the app may have stored meanwhile), merge, put. */
async function flush(changed) {
	const byBucket = new Map();
	for (const [k, e] of changed) {
		const b = bucketKey(k);
		(byBucket.get(b) ?? byBucket.set(b, {}).get(b))[k] = e;
	}
	if (DRY) {
		log(`dry run: would store ${changed.size} artists in ${byBucket.size} buckets`);
		changed.clear();
		return;
	}
	const tmp = path.join(os.tmpdir(), `cabin-artistindex-${process.pid}.json`);
	for (const [b, add] of byBucket) {
		const cur = await readBucket(b);
		await fs.writeFile(tmp, JSON.stringify({ ...cur, ...add }));
		await wrangler(['kv', 'key', 'put', b, '--path', tmp, '--binding', 'CABIN_KV', '--remote']);
	}
	await wrangler(['kv', 'key', 'put', 'ext:gen', String(Date.now()), '--binding', 'CABIN_KV', '--remote']);
	await fs.rm(tmp, { force: true });
	log(`stored ${changed.size} artists (${byBucket.size} buckets)`);
	changed.clear();
}

// --- MusicBrainz -------------------------------------------------------------------------------------

let mbLast = 0;
async function mb(p) {
	for (let attempt = 0; attempt < 4; attempt++) {
		const wait = mbLast + MB_PACE_MS - Date.now();
		if (wait > 0) await sleep(wait);
		mbLast = Date.now();
		const res = await fetch(`https://musicbrainz.org/ws/2/${p}${p.includes('?') ? '&' : '?'}fmt=json`, {
			headers: { 'User-Agent': MB_UA, Accept: 'application/json' }
		}).catch(() => null);
		if (res?.ok) return res.json();
		if (res?.status === 404) return null;
		await sleep(5000 * (attempt + 1)); // 503 = slow down
	}
	throw new Error(`MusicBrainz unreachable (${p.slice(0, 60)})`);
}

const luc = (s) => s.replace(/([+\-&|!(){}[\]^"~*?:\\/])/g, '\\$1');
/** Album titles compared loosely: no (Deluxe Edition)/[Remastered], no punctuation. */
const albumKey = (s) =>
	norm(s)
		.replace(/\s*[([][^)\]]*[)\]]/g, '')
		.replace(/[^\p{L}\p{N}]+/gu, '')
		.trim();

/** MusicBrainz id for an artist without one in Plex, or null when not sure. */
export async function findMbid(name, discogsUrl, plexKey) {
	// a. Discogs → MusicBrainz: MusicBrainz keeps links to Discogs artist pages.
	const did = discogsUrl?.match(/discogs\.com\/artist\/(\d+)/)?.[1];
	if (did) {
		const u = await mb(`url?resource=${encodeURIComponent(`https://www.discogs.com/artist/${did}`)}&inc=artist-rels`);
		const ids = [...new Set((u?.relations ?? []).map((r) => r?.artist?.id).filter(Boolean))];
		if (ids.length === 1) return { mbid: ids[0], via: 'Discogs' };
	}
	// b. Name (main artist only) + one shared album.
	const main = mainArtist(name) || name;
	const s = await mb(`artist?query=${encodeURIComponent(`artist:"${luc(main)}"`)}&limit=10`);
	const same = (s?.artists ?? []).filter(
		(a) =>
			(a.score ?? 0) >= 90 &&
			[a.name, a['sort-name'], ...(a.aliases ?? []).map((x) => x.name)].some((n) => n && norm(n) === norm(main))
	);
	if (!same.length) return null;
	const mine = new Set((await albumTitles(plexKey)).map(albumKey).filter(Boolean));
	if (!mine.size) return null;
	for (const a of same.slice(0, 3)) {
		const rg = await mb(`release-group?artist=${a.id}&limit=100`);
		if ((rg?.['release-groups'] ?? []).some((g) => mine.has(albumKey(String(g.title ?? ''))))) {
			return { mbid: a.id, via: 'naam + album' };
		}
	}
	// Dance: Plex "albums" are often singles MusicBrainz files differently — compare track titles.
	const songs = await trackTitles(plexKey);
	if (!songs.length) return null;
	const want = new Set(songs.map(albumKey).filter(Boolean));
	const or = [...new Set(songs.map(baseTitle).filter(Boolean))].slice(0, 8).map((t) => `recording:"${luc(t)}"`).join(' OR ');
	for (const a of same.slice(0, 3)) {
		const r = await mb(`recording?query=${encodeURIComponent(`arid:${a.id} AND (${or})`)}&limit=25`);
		if ((r?.recordings ?? []).some((x) => want.has(albumKey(String(x.title ?? ''))) || want.has(albumKey(baseTitle(String(x.title ?? '')))))) {
			return { mbid: a.id, via: 'naam + nummer' };
		}
	}
	return null;
}

// --- main ----------------------------------------------------------------------------------------------

async function main() {
	const t0 = Date.now();
	const env = devVars();
	TOKEN = plexToken();
	let state = { mb: {}, fan: {} };
	try {
		state = { mb: {}, fan: {}, ...JSON.parse(await fs.readFile(STATE, 'utf8')) };
	} catch {
		/* first run */
	}
	const fresh = (t) => t && Date.now() - t < RETRY_DAYS * 86400e3;
	const saveState = async () => {
		if (DRY) return;
		await fs.mkdir(STATE_DIR, { recursive: true });
		await fs.writeFile(STATE, JSON.stringify(state));
	};

	let artists = await plexArtists();
	if (ONLY) artists = artists.filter((a) => norm(a.name) === norm(ONLY));
	log(`${artists.length} artists in Plex`);

	const stored = {};
	for (let i = 0; i < BUCKETS; i++) Object.assign(stored, await readBucket(`ext:artists:${i}`));
	log(`${Object.keys(stored).length} artists in the store`);

	const changed = new Map();
	const n = { added: 0, mbDiscogs: 0, mbName: 0, mbNone: 0, wide: 0, errors: 0 };
	let work = 0;
	for (const a of artists) {
		if (work >= LIMIT) break;
		const k = norm(a.name);
		let e = stored[k];
		try {
			// 1. New artist: the full lookup.
			if (!e) {
				work++;
				const { out, dz, ctx } = await lookupArtist(env, a.name, a.mbid);
				if (ctx.failed) {
					log(`  ${a.name}: skipped, ${ctx.why.join('; ')}`);
					n.errors++;
					await sleep(LOOKUP_PACE_MS * 3);
					continue;
				}
				e = cleanEntry({ ...out, deezer: dz });
				stored[k] = e;
				changed.set(k, e);
				n.added++;
				log(`+ ${a.name}${e.wide.length ? ' (brede foto)' : ''}`);
				await sleep(LOOKUP_PACE_MS);
			}
			// 2. MusicBrainz id.
			let mbid = a.mbid ?? e.mbid ?? null;
			if (mbid && e.mbid !== mbid) {
				e = { ...e, mbid };
				stored[k] = e;
				changed.set(k, e);
			}
			if (!mbid && !fresh(state.mb[k])) {
				work++;
				const hit = await findMbid(a.name, e.discogs?.url, a.key);
				state.mb[k] = Date.now();
				if (hit) {
					mbid = hit.mbid;
					e = { ...e, mbid };
					stored[k] = e;
					changed.set(k, e);
					hit.via === 'Discogs' ? n.mbDiscogs++ : n.mbName++;
					log(`  ${a.name}: MusicBrainz via ${hit.via}`);
				} else {
					n.mbNone++;
					log(`  ${a.name}: geen zekere MusicBrainz-match${e.discogs?.url ? '' : ' (geen Discogs)'}`);
				}
			}
			// 3. Still no wide photo: fanart.tv (and TheAudioDB by id for missing bio/photo).
			if (mbid && !e.wide.length && !fresh(state.fan[mbid])) {
				work++;
				const ctx = { failed: false, why: [] };
				const fa = await fanart(env, ctx, mbid);
				const adb = !e.bioNL && !e.bioEN || !e.thumb ? await audioDb(env, ctx, '', mbid) : null;
				if (!ctx.failed && !ctx.shaky) state.fan[mbid] = Date.now();
				const wide = fa.length ? fa : adb?.wide ?? [];
				if (wide.length || adb) {
					const sources = [...new Set([...e.sources, ...(fa.length ? ['fanart.tv'] : []), ...(adb ? ['TheAudioDB'] : [])])];
					e = cleanEntry({
						...e,
						wide: wide.length ? wide : e.wide,
						thumb: e.thumb ?? adb?.thumb ?? null,
						bioNL: e.bioNL ?? adb?.bioNL ?? null,
						bioEN: e.bioEN ?? adb?.bioEN ?? null,
						sources
					});
					stored[k] = e;
					changed.set(k, e);
					if (wide.length) {
						n.wide++;
						log(`  ${a.name}: brede foto (${fa.length ? 'fanart.tv' : 'TheAudioDB'})`);
					}
				}
				await sleep(adb ? 2000 : 300);
			}
		} catch (err) {
			n.errors++;
			log(`  ${a.name}: ${err instanceof Error ? err.message : err}`);
		}
		if (changed.size >= FLUSH_EVERY) {
			await flush(changed);
			await saveState();
		}
	}
	if (changed.size) await flush(changed);
	await saveState();
	const min = ((Date.now() - t0) / 60000).toFixed(1);
	log(
		`done in ${min} min: ${n.added} new artists, MusicBrainz id via Discogs ${n.mbDiscogs} / via name+album ${n.mbName} / not sure ${n.mbNone}, ` +
			`${n.wide} new wide photos, ${n.errors} errors`
	);
}

export function setToken(t) {
	TOKEN = t;
}

if (import.meta.main) {
	main().catch((e) => {
		console.error('artistindex:', e instanceof Error ? e.message : e);
		process.exit(1);
	});
}
