// /ext/artist?name=…&mbid=… — extra artist images and bio from outside Plex, for the Studio look.
//
// Sources (no account needed today):
//  - TheAudioDB: wide fanart (1280×720), portrait, biography (often Dutch too). Free v1 key "123"
//    by default; set a personal key with `wrangler secret put AUDIODB_KEY` (never in the repo).
//    Looked up by MusicBrainz id when Plex has one (exact), else by exact name.
//  - Deezer: square artist photo (1000×1000), covers far more DJs/producers. No key.
// Only the artist's name/MBID leave the Worker. Answers are edge-cached for 14 days (misses for 1).

export interface ExtEnv {
	AUDIODB_KEY?: string;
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
			sources: (Array.isArray(e.sources) ? e.sources : []).filter((x: unknown) => x === 'TheAudioDB' || x === 'Deezer')
		};
		const b = bucketKey(k);
		(byBucket.get(b) ?? byBucket.set(b, {}).get(b)!)[k] = clean;
		n++;
	}
	for (const [b, add] of byBucket) {
		const cur = await readBucket(env, b);
		await env.CABIN_KV.put(b, JSON.stringify({ ...cur, ...add }));
	}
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
}

const HIT_TTL = 14 * 86400;
const MISS_TTL = 86400;

async function getJson(url: string): Promise<any> {
	const res = await fetch(url, { headers: { Accept: 'application/json', 'User-Agent': 'Teslaplex/1.0' } });
	if (!res.ok) throw new Error(`HTTP ${res.status}`);
	return res.json();
}

/** Per request: did a source fail (rate limit, outage)? Then the answer must not be cached. */
type Ctx = { failed: boolean };
const soft = (ctx: Ctx) => () => {
	ctx.failed = true;
	return null;
};

const norm = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim();

async function audioDb(env: ExtEnv, ctx: Ctx, name: string, mbid: string | null): Promise<Partial<ExtArtist> | null> {
	const key = encodeURIComponent((env.AUDIODB_KEY ?? '').trim() || '123');
	let a: any = null;
	if (mbid) {
		const d = await getJson(`https://www.theaudiodb.com/api/v1/json/${key}/artist-mb.php?i=${encodeURIComponent(mbid)}`).catch(soft(ctx));
		a = d?.artists?.[0] ?? null;
	}
	if (!a && name) {
		const d = await getJson(`https://www.theaudiodb.com/api/v1/json/${key}/search.php?s=${encodeURIComponent(name)}`).catch(soft(ctx));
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
		bioEN: (a.strBiographyEN ?? a.strBiography)?.trim() || null // English is plain strBiography in practice
	};
}

async function deezer(ctx: Ctx, name: string): Promise<string | null> {
	if (!name) return null;
	const d = await getJson(`https://api.deezer.com/search/artist?q=${encodeURIComponent(name)}&limit=5`).catch(soft(ctx));
	const hit = (d?.data ?? []).find((x: any) => norm(x?.name ?? '') === norm(name));
	const pic: string | undefined = hit?.picture_xl;
	// Deezer's "no picture" placeholder has an empty hash: …/images/artist//1000x1000…
	return pic && !pic.includes('/artist//') ? pic : null;
}

export async function handleExtArtist(request: Request, env: ExtEnv, url: URL): Promise<Response> {
	const name = (url.searchParams.get('name') ?? '').trim().slice(0, 200);
	const mbidRaw = (url.searchParams.get('mbid') ?? '').trim();
	const mbid = /^[0-9a-f-]{36}$/i.test(mbidRaw) ? mbidRaw.toLowerCase() : null;
	if (!name && !mbid) return new Response('missing name', { status: 400 });

	// Cache per normalized query (the request URL itself may differ in casing/order).
	const cacheKey = new Request(`https://ext-cache.invalid/artist/v2?n=${encodeURIComponent(norm(name))}&m=${mbid ?? ''}`);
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
	const ctx: Ctx = { failed: false };
	let [adb, dz] = await Promise.all([audioDb(env, ctx, name, mbid), deezer(ctx, name)]);
	if (main && norm(main) !== norm(name)) {
		if (!adb) adb = await audioDb(env, ctx, main, null);
		if (!dz) dz = await deezer(ctx, main);
	}
	const out: ExtArtist = {
		wide: adb?.wide ?? [],
		thumb: adb?.thumb ?? dz ?? null,
		bioNL: adb?.bioNL ?? null,
		bioEN: adb?.bioEN ?? null,
		sources: [...(adb ? ['TheAudioDB'] : []), ...(dz ? ['Deezer'] : [])]
	};
	// Deezer's square photo is also usable as a (blurred) hero when there is no wide one.
	if (dz && !out.thumb) out.thumb = dz;
	const body = JSON.stringify({ ...out, deezer: dz, partial: ctx.failed });
	const hit = out.wide.length > 0 || !!out.thumb || !!out.bioNL || !!out.bioEN;
	// A source that failed (e.g. TheAudioDB's 30/min limit) may know more next time: don't cache.
	const res = new Response(body, {
		headers: {
			'content-type': 'application/json',
			'cache-control': ctx.failed ? 'no-store' : `public, max-age=${hit ? HIT_TTL : MISS_TTL}`
		}
	});
	if (!ctx.failed) await cache.put(cacheKey, res.clone());
	// Only a fresh answer carries this: it tells the bulk run that the services were asked (pace).
	const out2 = new Response(res.body, res);
	out2.headers.set('x-ext-live', '1');
	return out2;
}
