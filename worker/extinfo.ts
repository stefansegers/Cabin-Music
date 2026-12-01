// /ext/artist?name=…&mbid=… — extra artist images and bio from outside Plex, for the Studio look.
//
// Sources (no account needed today):
//  - TheAudioDB: wide fanart (1280×720), portrait, biography (often Dutch too). Free v1 key "123"
//    by default; set a personal key with `wrangler secret put AUDIODB_KEY` (never in the repo).
//    Looked up by MusicBrainz id when Plex has one (exact), else by exact name.
//  - Deezer: square artist photo (1000×1000), covers far more DJs/producers. No key.
//  - Discogs: profile text, real name, aliases, members and a photo — strong on dance/electronic.
//    Needs a personal token: `wrangler secret put DISCOGS_TOKEN` (never in the repo). Asked only
//    when the others left a gap (bio or photo), to stay well inside its 60 requests/minute.
// Only the artist's name/MBID leave the Worker. Answers are edge-cached for 14 days (misses for 1).

export interface ExtEnv {
	AUDIODB_KEY?: string;
	DISCOGS_TOKEN?: string;
	/** fanart.tv personal API key (secret): HD artist backgrounds by MusicBrainz id. */
	FANART_KEY?: string;
	/** Durable store for the bulk run (Settings → Artiestbeelden ophalen). */
	CABIN_KV?: {
		get(key: string, opts?: { cacheTtl?: number }): Promise<string | null>;
		put(key: string, value: string): Promise<void>;
	};
}

// ── Durable store ───────────────────────────────────────────────────────────────────────────────
// The bulk run fills KV with every artist's answer, so lookups no longer depend on the edge cache
// (which forgets) or on TheAudioDB's rate limit. 16 buckets keyed by a hash of the normalized name:
// few enough that a run stays far below KV's free 1,000 writes/day, small enough to read per lookup.
const BUCKETS = 16;
const bucketKey = (n: string) => {
	let h = 0;
	for (let i = 0; i < n.length; i++) h = (h * 31 + n.charCodeAt(i)) >>> 0;
	return `ext:artists:${h % BUCKETS}`;
};
type Stored = Omit<ExtArtist, 'sources'> & { sources: string[]; deezer: string | null };

async function readBucket(env: ExtEnv, key: string): Promise<Record<string, Stored>> {
	if (!env.CABIN_KV) return {};
	try {
		return JSON.parse((await env.CABIN_KV.get(key, { cacheTtl: 300 })) ?? '{}');
	} catch {
		return {};
	}
}

const httpsUrl = (u: unknown): string | null =>
	typeof u === 'string' && u.length <= 500 && /^https:\/\/[^\s"'<>]+$/.test(u) ? u : null;
const text = (v: unknown, max: number): string | null => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);

/** POST /ext/store {entries: {name: answer}} — merge answers of the bulk run into KV. */
export async function handleExtStore(request: Request, env: ExtEnv): Promise<Response> {
	if (!env.CABIN_KV) return new Response('no store', { status: 404 });
	if (request.method !== 'POST') return new Response('method', { status: 405 });
	const raw = await request.text();
	if (raw.length > 4_000_000) return new Response('too large', { status: 413 });
	let entries: Record<string, any>;
	try {
		entries = JSON.parse(raw)?.entries ?? {};
	} catch {
		return new Response('bad json', { status: 400 });
	}
	const byBucket = new Map<string, Record<string, Stored>>();
	let n = 0;
	for (const [name, e] of Object.entries(entries).slice(0, 2000)) {
		const k = norm(name).slice(0, 200);
		if (!k || !e || typeof e !== 'object') continue;
		const clean: Stored = {
			wide: (Array.isArray(e.wide) ? e.wide : []).map(httpsUrl).filter(Boolean).slice(0, 5) as string[],
			thumb: httpsUrl(e.thumb),
			deezer: httpsUrl(e.deezer),
			bioNL: text(e.bioNL, 8000),
			bioEN: text(e.bioEN, 8000),
			sources: (Array.isArray(e.sources) ? e.sources : []).filter((x: unknown) =>
				['TheAudioDB', 'Deezer', 'Discogs', 'fanart.tv'].includes(x as string)
			),
			discogs:
				e.discogs && typeof e.discogs === 'object' && httpsUrl(e.discogs.url)
					? {
							url: httpsUrl(e.discogs.url)!,
							image: httpsUrl(e.discogs.image),
							wide: httpsUrl(e.discogs.wide),
							bio: text(e.discogs.bio, 8000),
							realname: text(e.discogs.realname, 200),
							aliases: (Array.isArray(e.discogs.aliases) ? e.discogs.aliases : []).map((x: unknown) => text(x, 120)).filter(Boolean).slice(0, 12) as string[],
							members: (Array.isArray(e.discogs.members) ? e.discogs.members : []).map((x: unknown) => text(x, 120)).filter(Boolean).slice(0, 12) as string[]
						}
					: null
		};
		const b = bucketKey(k);
		(byBucket.get(b) ?? byBucket.set(b, {}).get(b)!)[k] = clean;
		n++;
	}
	for (const [b, add] of byBucket) {
		const cur = await readBucket(env, b);
		await env.CABIN_KV.put(b, JSON.stringify({ ...cur, ...add }));
	}
	if (n) await env.CABIN_KV.put('ext:gen', String(Date.now())); // retire older edge-cached answers
	return new Response(JSON.stringify({ ok: true, stored: n, buckets: byBucket.size }), {
		headers: { 'content-type': 'application/json', 'cache-control': 'no-store' }
	});
}

export interface ExtArtist {
	wide: string[]; // landscape backgrounds, best first
	thumb: string | null; // portrait/square photo
	bioNL: string | null;
	bioEN: string | null;
	sources: string[];
	/** From Discogs (all optional): */
	discogs?: {
		url: string;
		image: string | null;
		/** A landscape photo (DJ booth, stage) — usable as a wide hero. */
		wide?: string | null;
		bio: string | null; // English, markup stripped
		realname: string | null;
		aliases: string[];
		members: string[];
	} | null;
}

const HIT_TTL = 14 * 86400;
const MISS_TTL = 86400;

async function getJson(url: string): Promise<any> {
	const res = await fetch(url, { headers: { Accept: 'application/json', 'User-Agent': 'Teslaplex/1.0' } });
	if (!res.ok) throw new Error(`HTTP ${res.status}`);
	return res.json();
}

/** Per request: did a source fail (rate limit, outage)? Then the answer must not be cached. */
/** failed: a core source (TheAudioDB/Deezer) failed → don't cache, the bulk run retries.
 *  shaky: only Discogs failed — from Cloudflare's shared egress it is often rate-limited per IP
 *  (60/min shared with everyone), so that alone must not block caching: cache for a day instead. */
type Ctx = { failed: boolean; shaky?: boolean; why: string[] };
const soft = (ctx: Ctx, src = '') => (e?: unknown) => {
	if (src === 'Discogs' || src === 'fanart.tv') ctx.shaky = true;
	else ctx.failed = true;
	ctx.why.push(`${src}: ${e instanceof Error ? e.message : String(e)}`.slice(0, 200));
	return null;
};

const norm = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim();

async function audioDb(
	env: ExtEnv,
	ctx: Ctx,
	name: string,
	mbid: string | null
): Promise<(Partial<ExtArtist> & { mbid?: string | null }) | null> {
	const key = encodeURIComponent((env.AUDIODB_KEY ?? '').trim() || '123');
	let a: any = null;
	if (mbid) {
		const d = await getJson(`https://www.theaudiodb.com/api/v1/json/${key}/artist-mb.php?i=${encodeURIComponent(mbid)}`).catch(soft(ctx, 'TheAudioDB'));
		a = d?.artists?.[0] ?? null;
	}
	if (!a && name) {
		const d = await getJson(`https://www.theaudiodb.com/api/v1/json/${key}/search.php?s=${encodeURIComponent(name)}`).catch(soft(ctx, 'TheAudioDB'));
		a = (d?.artists ?? []).find((x: any) => norm(x?.strArtist ?? '') === norm(name)) ?? null;
	}
	if (!a) return null;
	const wide = ['strArtistFanart', 'strArtistFanart2', 'strArtistFanart3', 'strArtistFanart4', 'strArtistWideThumb']
		.map((k) => a[k])
		.filter((u: unknown): u is string => typeof u === 'string' && /^https:\/\//.test(u));
	return {
		wide,
		thumb: typeof a.strArtistThumb === 'string' && a.strArtistThumb ? a.strArtistThumb : null,
		bioNL: a.strBiographyNL?.trim() || null,
		bioEN: (a.strBiographyEN ?? a.strBiography)?.trim() || null, // English is plain strBiography in practice
		mbid: typeof a.strMusicBrainzID === 'string' && /^[0-9a-f-]{36}$/i.test(a.strMusicBrainzID) ? a.strMusicBrainzID.toLowerCase() : null
	};
}

async function deezer(ctx: Ctx, name: string): Promise<string | null> {
	if (!name) return null;
	const d = await getJson(`https://api.deezer.com/search/artist?q=${encodeURIComponent(name)}&limit=5`).catch(soft(ctx, 'Deezer'));
	const hit = (d?.data ?? []).find((x: any) => norm(x?.name ?? '') === norm(name));
	const pic: string | undefined = hit?.picture_xl;
	// Deezer's "no picture" placeholder has an empty hash: …/images/artist//1000x1000…
	return pic && !pic.includes('/artist//') ? pic : null;
}

/** fanart.tv HD backgrounds (1920×1080) for a MusicBrainz id, most-liked first. 404 = none. */
async function fanart(env: ExtEnv, ctx: Ctx, mbid: string | null): Promise<string[]> {
	const key = (env.FANART_KEY ?? '').trim();
	if (!key || !mbid) return [];
	const res = await fetch(`https://webservice.fanart.tv/v3/music/${encodeURIComponent(mbid)}?api_key=${encodeURIComponent(key)}`, {
		headers: { Accept: 'application/json', 'User-Agent': 'Teslaplex/1.0' }
	}).catch(soft(ctx, 'fanart.tv'));
	if (!res || res.status === 404) return [];
	if (!res.ok) {
		soft(ctx, 'fanart.tv')(new Error(`HTTP ${res.status}`));
		return [];
	}
	const d: any = await res.json().catch(() => null);
	return (Array.isArray(d?.artistbackground) ? d.artistbackground : [])
		.slice()
		.sort((a: any, b: any) => Number(b?.likes ?? 0) - Number(a?.likes ?? 0))
		.map((x: any) => x?.url)
		.filter((u: unknown): u is string => typeof u === 'string' && u.startsWith('https://'))
		.slice(0, 4);
}

/** GET /ext/fanart?mbid=… — just fanart.tv's backgrounds (top-up run for artists stored without a
 *  wide photo). Edge-cached: a hit for two weeks, none for a day. */
export async function handleExtFanart(env: ExtEnv, url: URL): Promise<Response> {
	const raw = (url.searchParams.get('mbid') ?? '').trim();
	const mbid = /^[0-9a-f-]{36}$/i.test(raw) ? raw.toLowerCase() : null;
	if (!mbid) return new Response('missing mbid', { status: 400 });
	const cacheKey = new Request(`https://ext-cache.invalid/fanart/v1?m=${mbid}`);
	const cache = (caches as unknown as { default: Cache }).default;
	const cached = await cache.match(cacheKey);
	if (cached) return cached;
	const ctx: Ctx = { failed: false, why: [] };
	const wide = await fanart(env, ctx, mbid);
	const res = new Response(JSON.stringify({ wide, failed: ctx.why }), {
		headers: {
			'content-type': 'application/json',
			'cache-control': ctx.shaky ? 'no-store' : `public, max-age=${wide.length ? HIT_TTL : MISS_TTL}`
		}
	});
	if (!ctx.shaky) await cache.put(cacheKey, res.clone());
	return res;
}

/** Discogs profile markup → plain text: [a=Name] → Name, [l=Label] → Label, [url=…]x[/url] → x. */
function discogsText(t: string): string {
	return t
		.replace(/\[(?:a|l|r|m)=([^\]]+)\]/g, '$1')
		.replace(/\[(?:a|l|r|m)\d+\]/g, '')
		.replace(/\[url=[^\]]*\]([^[]*)\[\/url\]/g, '$1')
		.replace(/\[\/?(?:b|i|u)\]/g, '')
		.replace(/\r\n/g, '\n')
		.trim();
}

async function discogs(env: ExtEnv, ctx: Ctx, name: string): Promise<ExtArtist['discogs']> {
	const token = (env.DISCOGS_TOKEN ?? '').trim();
	if (!token || !name) return null;
	const headers = { Authorization: `Discogs token=${token}`, 'User-Agent': 'Teslaplex/1.0', Accept: 'application/json' };
	const get = async (url: string) => {
		const res = await fetch(url, { headers });
		if (!res.ok) {
			// Discogs says whose limit it is: per token (x-discogs-ratelimit*) or a block upstream.
			const h = res.headers;
			const lim = h.get('x-discogs-ratelimit');
			const left = h.get('x-discogs-ratelimit-remaining');
			const body = (await res.text().catch(() => '')).replace(/\s+/g, ' ').slice(0, 60);
			throw new Error(`HTTP ${res.status} limit=${lim ?? '-'} left=${left ?? '-'} server=${h.get('server') ?? '-'} ${body}`);
		}
		return res.json() as Promise<any>;
	};
	const d = await get(
		`https://api.discogs.com/database/search?type=artist&per_page=10&q=${encodeURIComponent(name)}`
	).catch(soft(ctx, 'Discogs'));
	// Discogs numbers same-named artists: "Anti-Chaos (2)". Take the best-ranked exact match.
	const hit = (d?.results ?? []).find((r: any) => norm(String(r?.title ?? '').replace(/\s*\(\d+\)$/, '')) === norm(name));
	if (!hit?.id) return null;
	const a = await get(`https://api.discogs.com/artists/${hit.id}`).catch(soft(ctx, 'Discogs'));
	if (!a) return null;
	const imgs: any[] = Array.isArray(a.images) ? a.images : [];
	const img = imgs.find((i) => i.type === 'primary') ?? imgs[0];
	// Discogs often has landscape shots of DJs: the widest big-enough one can serve as a hero.
	const land = imgs
		.filter((i) => typeof i?.uri === 'string' && i.uri.startsWith('https://') && i.width >= 800 && i.width >= 1.35 * i.height)
		.sort((x, y) => y.width - x.width)[0];
	const names = (v: unknown) => (Array.isArray(v) ? v.map((x: any) => String(x?.name ?? '').replace(/\s*\(\d+\)$/, '')).filter(Boolean) : []);
	return {
		url: typeof a.uri === 'string' ? a.uri : `https://www.discogs.com/artist/${hit.id}`,
		image: typeof img?.uri === 'string' && img.uri.startsWith('https://') ? img.uri : null,
		wide: land?.uri ?? null,
		bio: a.profile ? discogsText(String(a.profile)) || null : null,
		realname: a.realname ? discogsText(String(a.realname)) : null,
		aliases: names(a.aliases).slice(0, 12),
		members: names(a.members).slice(0, 12)
	};
}

export async function handleExtArtist(request: Request, env: ExtEnv, url: URL): Promise<Response> {
	const name = (url.searchParams.get('name') ?? '').trim().slice(0, 200);
	const mbidRaw = (url.searchParams.get('mbid') ?? '').trim();
	const mbid = /^[0-9a-f-]{36}$/i.test(mbidRaw) ? mbidRaw.toLowerCase() : null;
	if (!name && !mbid) return new Response('missing name', { status: 400 });

	// ?stored=1: only what the bulk run stored (KV), 404 otherwise — for the top-up run, which must
	// not set off live lookups (Discogs is rate-limited from Cloudflare anyway).
	if (url.searchParams.get('stored') === '1') {
		const hit = (await readBucket(env, bucketKey(norm(name))))[norm(name)];
		return new Response(hit ? JSON.stringify(hit) : 'not stored', {
			status: hit ? 200 : 404,
			headers: { 'content-type': 'application/json', 'cache-control': 'no-store' }
		});
	}

	// Cache per normalized query (the request URL itself may differ in casing/order). The store's
	// generation is part of the key: every bulk-run flush bumps it, so older edge-cached answers
	// (e.g. without Discogs) stop hiding what the run just stored.
	const gen = env.CABIN_KV ? ((await env.CABIN_KV.get('ext:gen', { cacheTtl: 60 }).catch(() => null)) ?? '0') : '0';
	const cacheKey = new Request(
		`https://ext-cache.invalid/artist/v3?g=${encodeURIComponent(gen)}&n=${encodeURIComponent(norm(name))}&m=${mbid ?? ''}`
	);
	const cache = (caches as unknown as { default: Cache }).default;
	const cached = await cache.match(cacheKey);
	if (cached) return cached;

	// Filled by the bulk run: answer from KV without asking the services again.
	const stored = (await readBucket(env, bucketKey(norm(name))))[norm(name)];
	if (stored) {
		const res = new Response(JSON.stringify({ ...stored, partial: false }), {
			headers: { 'content-type': 'application/json', 'cache-control': `public, max-age=${HIT_TTL}` }
		});
		await cache.put(cacheKey, res.clone());
		return res;
	}

	// "A, B" / "A feat. B" / "A & B" are rarely known as such: fall back to the main artist.
	const main = name.split(/\s+(?:feat\.?|ft\.?|featuring|vs\.?|x|&)\s+|\s*[,;/]\s*/i)[0]?.trim() ?? '';
	const ctx: Ctx = { failed: false, why: [] };
	let [adb, dz] = await Promise.all([audioDb(env, ctx, name, mbid), deezer(ctx, name)]);
	if (main && norm(main) !== norm(name)) {
		if (!adb) adb = await audioDb(env, ctx, main, null);
		if (!dz) dz = await deezer(ctx, main);
	}
	// fanart.tv: HD backgrounds when TheAudioDB has no wide photo. Needs a MusicBrainz id: Plex's,
	// else the one TheAudioDB found by name.
	const fa = adb?.wide?.length ? [] : await fanart(env, ctx, mbid ?? adb?.mbid ?? null);
	// Discogs fills the gaps (no bio, no photo, or no wide hero photo) — most of the dance long tail.
	let dg: ExtArtist['discogs'] = null;
	if (!(adb?.bioNL || adb?.bioEN) || !(adb?.thumb || dz) || !(adb?.wide?.length || fa.length)) {
		dg = await discogs(env, ctx, name);
		if (!dg && main && norm(main) !== norm(name)) dg = await discogs(env, ctx, main);
	}
	const out: ExtArtist = {
		wide: adb?.wide?.length ? adb.wide : fa.length ? fa : dg?.wide ? [dg.wide] : [],
		thumb: adb?.thumb ?? dz ?? dg?.image ?? null,
		bioNL: adb?.bioNL ?? null,
		bioEN: adb?.bioEN ?? null,
		sources: [
			...(adb ? ['TheAudioDB'] : []),
			...(fa.length ? ['fanart.tv'] : []),
			...(dz ? ['Deezer'] : []),
			...(dg ? ['Discogs'] : [])
		],
		discogs: dg
	};
	// Deezer's square photo is also usable as a (blurred) hero when there is no wide one.
	if (dz && !out.thumb) out.thumb = dz;
	// `failed` says which source failed and why (rate limit, auth, outage), for diagnosis.
	const body = JSON.stringify({ ...out, deezer: dz, partial: ctx.failed, failed: ctx.why });
	const hit = out.wide.length > 0 || !!out.thumb || !!out.bioNL || !!out.bioEN || !!dg;
	// A source that failed (e.g. TheAudioDB's 30/min limit) may know more next time: don't cache.
	const res = new Response(body, {
		headers: {
			'content-type': 'application/json',
			'cache-control': ctx.failed ? 'no-store' : `public, max-age=${hit && !ctx.shaky ? HIT_TTL : MISS_TTL}`
		}
	});
	if (!ctx.failed) await cache.put(cacheKey, res.clone());
	// Only a fresh answer carries this: it tells the bulk run that the services were asked (pace).
	const out2 = new Response(res.body, res);
	out2.headers.set('x-ext-live', '1');
	return out2;
}

// ── /ext/cover?artist=…&title=…&album=… ─────────────────────────────────────────────────────────
// An album cover for a track whose album has no art in Plex. Deezer first (by track, then by
// album; no key), then Discogs release search (with the token). Edge-cached for 30 days.
const COVER_TTL = 30 * 86400;

export async function handleExtCover(env: ExtEnv, url: URL): Promise<Response> {
	const artist = (url.searchParams.get('artist') ?? '').trim().slice(0, 200);
	const title = (url.searchParams.get('title') ?? '').trim().slice(0, 200);
	const album = (url.searchParams.get('album') ?? '').trim().slice(0, 200);
	if (!artist || (!title && !album)) return new Response('missing artist/title', { status: 400 });

	const cacheKey = new Request(
		`https://ext-cache.invalid/cover/v2?a=${encodeURIComponent(norm(artist))}&t=${encodeURIComponent(norm(title))}&b=${encodeURIComponent(norm(album))}`
	);
	const cache = (caches as unknown as { default: Cache }).default;
	const cached = await cache.match(cacheKey);
	if (cached) return cached;

	const ctx: Ctx = { failed: false, why: [] };
	const main = artist.split(/\s+(?:feat\.?|ft\.?|featuring|vs\.?|x|&)\s+|\s*[,;/]\s*/i)[0]?.trim() || artist;
	const plain = (t: string) => norm(t.replace(/\s*[([].*?[)\]]\s*/g, ' '));
	const artistOk = (n: string) => {
		const a = norm(n ?? '');
		return a === norm(artist) || a === norm(main) || norm(artist).includes(a) || a.includes(norm(main));
	};
	let cover: string | null = null;
	let from = '';

	// Deezer by track: the track's own album (singles/EPs are often only here). Plain search — the
	// advanced artist:"…" track:"…" form misses a lot. Only an exact title + artist match counts: a
	// different song's cover would be wrong.
	if (title) {
		const d = await getJson(
			`https://api.deezer.com/search/track?limit=15&q=${encodeURIComponent(`${main} ${title.replace(/\s*[([].*?[)\]]\s*/g, ' ').trim()}`)}`
		).catch(soft(ctx, 'Deezer'));
		const hits: any[] = (d?.data ?? []).filter((h: any) => artistOk(h?.artist?.name) && plain(h?.title ?? '') === plain(title));
		const hit = hits.find((h) => album && plain(h?.album?.title ?? '') === plain(album)) ?? hits[0];
		if (hit?.album?.cover_xl && !String(hit.album.cover_xl).includes('/cover//')) {
			cover = hit.album.cover_xl;
			from = 'Deezer';
		}
	}
	// Deezer by album.
	if (!cover && album) {
		const d = await getJson(
			`https://api.deezer.com/search/album?limit=10&q=${encodeURIComponent(`${main} ${album}`)}`
		).catch(soft(ctx, 'Deezer'));
		const hit = (d?.data ?? []).find((h: any) => artistOk(h?.artist?.name) && plain(h?.title ?? '') === plain(album));
		if (hit?.cover_xl && !String(hit.cover_xl).includes('/cover//')) {
			cover = hit.cover_xl;
			from = 'Deezer';
		}
	}
	// Discogs release search (vinyl/white labels, mix CDs).
	const token = (env.DISCOGS_TOKEN ?? '').trim();
	if (!cover && token) {
		const q = new URLSearchParams({ type: 'release', per_page: '10', artist: main });
		if (album) q.set('release_title', album);
		else q.set('track', title);
		const res = await fetch(`https://api.discogs.com/database/search?${q}`, {
			headers: { Authorization: `Discogs token=${token}`, 'User-Agent': 'Teslaplex/1.0', Accept: 'application/json' }
		}).catch(soft(ctx, 'Discogs'));
		if (res && !res.ok) soft(ctx, 'Discogs')(new Error(`HTTP ${res.status}`));
		const d: any = res?.ok ? await res.json().catch(() => null) : null;
		const hit = (d?.results ?? []).find(
			(r: any) => typeof r?.cover_image === 'string' && r.cover_image.startsWith('https://') && !/spacer\.gif$/.test(r.cover_image)
		);
		if (hit) {
			cover = hit.cover_image;
			from = 'Discogs';
		}
	}

	const res = new Response(JSON.stringify({ cover, from, partial: ctx.failed, failed: ctx.why }), {
		headers: {
			'content-type': 'application/json',
			'cache-control': ctx.failed && !cover ? 'no-store' : `public, max-age=${cover ? COVER_TTL : MISS_TTL}`
		}
	});
	if (!ctx.failed || cover) await cache.put(cacheKey, res.clone());
	return res;
}
