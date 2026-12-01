// Bulk run for artist images/bios (Settings → Artiestbeelden ophalen). Runs in a dedicated Web
// Worker: Chrome throttles timers in hidden tabs to about one per minute, workers are spared, so the
// run keeps its pace overnight with the tab in the background.
//
// For every artist of the chosen libraries: Plex metadata (for the MusicBrainz id) → /ext/artist
// (the Worker asks TheAudioDB + Deezer, or answers from its cache) → batched to /ext/store (KV).
// Paced to TheAudioDB's free limit (30 requests/min); backs off when a source was rate-limited.

/// <reference lib="webworker" />

export type SyncStart = {
	type: 'start';
	baseUri: string;
	plexToken: string; // server access token (Plex API)
	accountToken: string; // plex.tv account token (/ext/store checks who you are)
	clientId: string;
	sectionIds: string[];
	viaProxy: boolean;
	from: number; // resume: index in the sorted artist list
	/** 'fill' = top-up run: only artists already stored WITHOUT a wide photo, asked again at
	 *  fanart.tv by their MusicBrainz id (fast; no TheAudioDB/Discogs, so it runs from the live site). */
	mode?: 'full' | 'fill';
};
export type SyncMsg =
	| { type: 'total'; total: number }
	| { type: 'item'; index: number; name: string; wide: boolean; photo: boolean; bio: boolean; live: boolean }
	| { type: 'stored'; count: number }
	| { type: 'wait'; seconds: number; reason: string }
	| { type: 'done'; stopped: boolean }
	| { type: 'error'; message: string };

const PACE_MS = 3300; // per artist that needed the outside services: stays under TheAudioDB's 30/min and Discogs' 60/min
const FLUSH_EVERY = 400; // artists per /ext/store call (keeps KV writes low)
const SKIP = /^(various( artists)?|va|v\.a\.|verschillende artiesten|diverse artiesten|unknown artist)$/i;

let running = false;
const post = (m: SyncMsg) => (self as unknown as Worker).postMessage(m);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function plexUrl(cfg: SyncStart, path: string, q: Record<string, string | number>): string {
	const u = new URL(cfg.baseUri.replace(/\/+$/, '') + path);
	for (const [k, v] of Object.entries(q)) u.searchParams.set(k, String(v));
	u.searchParams.set('X-Plex-Token', cfg.plexToken);
	u.searchParams.set('X-Plex-Client-Identifier', cfg.clientId);
	return cfg.viaProxy ? `/plex?url=${encodeURIComponent(u.toString())}` : u.toString();
}

async function plex(cfg: SyncStart, path: string, q: Record<string, string | number> = {}): Promise<any> {
	const res = await fetch(plexUrl(cfg, path, q), { headers: { Accept: 'application/json' } });
	if (!res.ok) throw new Error(`Plex HTTP ${res.status}`);
	return (await res.json())?.MediaContainer ?? {};
}

async function artistList(cfg: SyncStart): Promise<{ key: string; name: string }[]> {
	const seen = new Set<string>();
	const out: { key: string; name: string }[] = [];
	for (const sec of cfg.sectionIds) {
		for (let start = 0; ; start += 1000) {
			const c = await plex(cfg, `/library/sections/${sec}/all`, {
				type: 8,
				sort: 'titleSort:asc',
				'X-Plex-Container-Start': start,
				'X-Plex-Container-Size': 1000
			});
			const items: any[] = c.Metadata ?? [];
			for (const a of items) {
				const name = String(a.title ?? '').trim();
				const k = name.toLowerCase();
				if (!name || SKIP.test(name) || seen.has(k)) continue;
				seen.add(k);
				out.push({ key: String(a.ratingKey), name });
			}
			if (items.length < 1000) break;
		}
	}
	return out;
}

async function flush(cfg: SyncStart, pending: Record<string, unknown>): Promise<void> {
	const names = Object.keys(pending);
	if (!names.length) return;
	for (let attempt = 0; attempt < 3; attempt++) {
		const res = await fetch('/ext/store', {
			method: 'POST',
			headers: { 'content-type': 'application/json', 'X-Plex-Token': cfg.accountToken },
			body: JSON.stringify({ entries: pending })
		}).catch(() => null);
		if (res?.ok) {
			post({ type: 'stored', count: names.length });
			for (const n of names) delete pending[n];
			return;
		}
		await sleep(15000);
	}
	throw new Error('Opslaan mislukt (/ext/store)');
}

const FILL_PACE_MS = 400; // fanart.tv: personal key, generous limit

/** Top-up for one artist: stored answer without a wide photo + fanart.tv → merged answer, or null. */
async function fillOne(name: string, mbid: string): Promise<{ entry: unknown | null; asked: boolean }> {
	const res = await fetch(`/ext/artist?${new URLSearchParams({ name, stored: '1' })}`).catch(() => null);
	if (!res?.ok) return { entry: null, asked: false }; // not stored: the full run handles it
	const stored: any = await res.json().catch(() => null);
	if (!stored || stored.wide?.length || !mbid) return { entry: null, asked: false };
	const f = await fetch(`/ext/fanart?mbid=${encodeURIComponent(mbid)}`).catch(() => null);
	const x: any = f?.ok ? await f.json().catch(() => null) : null;
	if (!x?.wide?.length) return { entry: null, asked: true };
	const sources = [...new Set([...(stored.sources ?? []), 'fanart.tv'])];
	return { entry: { ...stored, wide: x.wide, sources }, asked: true };
}

async function run(cfg: SyncStart) {
	running = true;
	const pending: Record<string, unknown> = {};
	try {
		const list = await artistList(cfg);
		post({ type: 'total', total: list.length });
		for (let i = cfg.from; i < list.length && running; i++) {
			const a = list[i];
			let mbid = '';
			try {
				const m = (await plex(cfg, `/library/metadata/${a.key}`)).Metadata?.[0];
				const g = (m?.Guid ?? []).find((x: any) => /^mbid:\/\//.test(x?.id ?? ''));
				if (g) mbid = String(g.id).slice(7);
			} catch {
				/* name only */
			}
			if (cfg.mode === 'fill') {
				const { entry, asked } = await fillOne(a.name, mbid);
				if (entry) pending[a.name] = entry;
				post({ type: 'item', index: i, name: a.name, wide: !!entry, photo: false, bio: false, live: asked });
				if (Object.keys(pending).length >= FLUSH_EVERY) await flush(cfg, pending);
				if (asked) await sleep(FILL_PACE_MS);
				continue;
			}
			const q = new URLSearchParams({ name: a.name });
			if (mbid) q.set('mbid', mbid);
			let x: any = null;
			let live = false;
			for (let attempt = 0; attempt < 4 && running; attempt++) {
				const res = await fetch(`/ext/artist?${q}`).catch(() => null);
				x = res?.ok ? await res.json().catch(() => null) : null;
				live = res?.headers.get('x-ext-live') === '1';
				if (x && !x.partial) break;
				// Rate-limited or a source was down: wait, then ask again.
				const wait = 60 * (attempt + 1);
				post({ type: 'wait', seconds: wait, reason: 'TheAudioDB-limiet bereikt' });
				await sleep(wait * 1000);
			}
			if (x && !x.partial) pending[a.name] = x;
			post({
				type: 'item',
				index: i,
				name: a.name,
				wide: !!x?.wide?.length,
				photo: !!(x?.thumb || x?.deezer),
				bio: !!(x?.bioNL || x?.bioEN),
				live
			});
			if (Object.keys(pending).length >= FLUSH_EVERY) await flush(cfg, pending);
			if (live) await sleep(PACE_MS);
		}
		await flush(cfg, pending);
		post({ type: 'done', stopped: !running });
	} catch (e) {
		await flush(cfg, pending).catch(() => {});
		post({ type: 'error', message: e instanceof Error ? e.message : String(e) });
	} finally {
		running = false;
	}
}

self.onmessage = (e: MessageEvent<SyncStart | { type: 'stop' }>) => {
	if (e.data.type === 'start' && !running) void run(e.data);
	if (e.data.type === 'stop') running = false;
};
