// Home layout — the order of the rows on Home and which ones show. PER PLEX ACCOUNT, synced like
// pins (/state/home through the Worker, KV keyed by the account behind the Plex token), so everyone
// who shares the server keeps their own Home, the same on their Mac, phone and car. Browser storage
// is the instant cache and the fallback when sync is unavailable.

import { readJSON, writeJSON, AccountStore, ClientIdStore } from '$lib/plex/storage';
import { STORAGE_PREFIX } from '$lib/plex/config';
import { session } from '$lib/stores/session.svelte';
import { logEvent } from '$lib/stores/debug.svelte';

/** Every row Home can show, in the default order (= how Home looked before this setting). */
export const HOME_ROWS = [
	{ id: 'pinned', label: 'Pinned' },
	{ id: 'dailyMixes', label: 'Made for you (Daily Mixes)' },
	{ id: 'decades', label: 'Decades' },
	{ id: 'mixesLive', label: 'Mixes & live' },
	{ id: 'continue', label: 'Continue listening' },
	{ id: 'mixes', label: 'Mixes for you' },
	{ id: 'recentlyPlayed', label: 'Recent plays' },
	{ id: 'recentlyAdded', label: 'Recently added' },
	{ id: 'onThisDay', label: 'On this day' },
	{ id: 'playlists', label: 'Recent playlists' },
	{ id: 'other', label: 'Other Plex rows' },
	{ id: 'loved', label: 'Loved' }
] as const;
export type HomeRowId = (typeof HOME_ROWS)[number]['id'];
const IDS = HOME_ROWS.map((r) => r.id) as string[];

type Layout = { order: string[]; hidden: string[] };
const DEFAULT: Layout = { order: [...IDS], hidden: [] };

/** Keep known rows in the saved order; rows added in a later version go where they are by default. */
function normalize(v: unknown): Layout {
	const raw = v as Partial<Layout> | null;
	const saved = Array.isArray(raw?.order) ? raw!.order.filter((id) => IDS.includes(id)) : [];
	const order = [...new Set(saved)];
	for (const id of IDS) {
		if (order.includes(id)) continue;
		const before = IDS.slice(0, IDS.indexOf(id)).reverse().find((p) => order.includes(p));
		order.splice(before ? order.indexOf(before) + 1 : 0, 0, id);
	}
	const hidden = Array.isArray(raw?.hidden) ? [...new Set(raw!.hidden.filter((id) => IDS.includes(id)))] : [];
	return { order, hidden };
}

function accountId(): string | null {
	const id = session.account?.id ?? AccountStore.get()?.id;
	return id == null ? null : String(id);
}
const cacheKey = () => {
	const id = accountId();
	return id ? `${STORAGE_PREFIX}home.${id}` : `${STORAGE_PREFIX}home`;
};

export const homeLayout = $state<Layout & { synced: boolean }>({
	...normalize(readJSON<Layout | null>(cacheKey(), null) ?? DEFAULT),
	synced: false
});

/** CSS order for a row (Home is one flex column). */
export function homeOrder(id: HomeRowId): number {
	return homeLayout.order.indexOf(id);
}
export function homeShown(id: HomeRowId): boolean {
	return !homeLayout.hidden.includes(id);
}

const SYNC_URL = '/state/home';
let syncAvailable = import.meta.env.PROD;

function syncHeaders(): Record<string, string> {
	const h: Record<string, string> = {};
	if (session.token) h['X-Plex-Token'] = session.token;
	const cid = ClientIdStore.get();
	if (cid) h['X-Plex-Client-Identifier'] = cid;
	return h;
}

function apply(l: Layout) {
	homeLayout.order = l.order;
	homeLayout.hidden = l.hidden;
}

/** Pull this account's synced layout (call once after connecting). */
export async function loadHomeLayout(): Promise<void> {
	apply(normalize(readJSON<Layout | null>(cacheKey(), null) ?? DEFAULT));
	homeLayout.synced = false;
	if (!syncAvailable || !session.token) return;
	try {
		const res = await fetch(SYNC_URL, { cache: 'no-store', credentials: 'same-origin', headers: syncHeaders() });
		if (res.status === 404) {
			syncAvailable = false; // no KV / gate off → this browser only
			return;
		}
		if (!res.ok) return;
		const remote = await res.json();
		if (remote !== null) {
			const l = normalize(remote);
			apply(l);
			writeJSON(cacheKey(), l);
		}
		homeLayout.synced = true;
	} catch (e) {
		logEvent(`home layout sync failed: ${(e as Error)?.message ?? e}`);
	}
}

function save() {
	const l: Layout = { order: [...homeLayout.order], hidden: [...homeLayout.hidden] };
	writeJSON(cacheKey(), l);
	if (!syncAvailable) return;
	void fetch(SYNC_URL, {
		method: 'PUT',
		credentials: 'same-origin',
		headers: { 'content-type': 'application/json', ...syncHeaders() },
		body: JSON.stringify(l)
	}).catch((e) => logEvent(`home layout save failed: ${(e as Error)?.message ?? e}`));
}

export function moveHomeRow(id: HomeRowId, delta: -1 | 1): void {
	const order = [...homeLayout.order];
	const i = order.indexOf(id);
	const j = i + delta;
	if (i < 0 || j < 0 || j >= order.length) return;
	[order[i], order[j]] = [order[j], order[i]];
	homeLayout.order = order;
	save();
}

export function setHomeRowShown(id: HomeRowId, on: boolean): void {
	homeLayout.hidden = on ? homeLayout.hidden.filter((h) => h !== id) : [...homeLayout.hidden, id];
	save();
}

export function resetHomeLayout(): void {
	apply({ order: [...IDS], hidden: [] });
	save();
}
