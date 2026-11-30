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
	return res;
}
