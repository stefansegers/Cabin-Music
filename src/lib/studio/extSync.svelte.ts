// Settings → Artiestbeelden ophalen: drives the bulk run (extSync.worker.ts) and keeps its progress
// in cabin.extSync, so a stopped or interrupted run resumes where it was.

import { readJSON, writeJSON } from '$lib/plex/storage';
import { STORAGE_PREFIX } from '$lib/plex/config';
import { getClientId } from '$lib/plex/identifiers';
import { session } from '$lib/stores/session.svelte';
import { library } from '$lib/stores/library.svelte';
import type { SyncMsg, SyncStart } from './extSync.worker';

const KEY = STORAGE_PREFIX + 'extSync';

type Saved = { done: number; total: number; wide: number; photo: number; bio: number; stored: number; finishedAt: number | null };
const saved = readJSON<Saved | null>(KEY, null);

export const extSync = $state({
	running: false,
	done: saved?.done ?? 0,
	total: saved?.total ?? 0,
	wide: saved?.wide ?? 0,
	photo: saved?.photo ?? 0,
	bio: saved?.bio ?? 0,
	stored: saved?.stored ?? 0,
	finishedAt: saved?.finishedAt ?? null,
	current: '',
	waiting: '',
	error: '',
	/** ms per artist over this session, for the time estimate */
	msPerItem: 0
});

/** Top-up run (only artists without a wide photo → fanart.tv). Not resumable: it is quick. */
export const extFill = $state({ running: false, done: 0, total: 0, found: 0, stored: 0, finishedAt: 0, current: '', error: '' });

let worker: Worker | null = null;
let fillWorker: Worker | null = null;
let wakeLock: { release(): Promise<void> } | null = null;
let t0 = 0;
let n0 = 0;

function persist() {
	writeJSON(KEY, {
		done: extSync.done,
		total: extSync.total,
		wide: extSync.wide,
		photo: extSync.photo,
		bio: extSync.bio,
		stored: extSync.stored,
		finishedAt: extSync.finishedAt
	} satisfies Saved);
}

async function keepAwake(on: boolean) {
	try {
		if (on && !wakeLock && 'wakeLock' in navigator) {
			wakeLock = await (navigator as any).wakeLock.request('screen');
		} else if (!on && wakeLock) {
			await wakeLock.release();
			wakeLock = null;
		}
	} catch {
		/* not supported / not allowed: the run still works while the Mac stays awake */
	}
}

export function startExtSync(): void {
	const a = session.active;
	if (extSync.running || extFill.running || !a || !session.token) return;
	// Music libraries only: audiobook "artists" are authors, no use looking them up.
	const sectionIds = library.sections.filter((s) => !/audiobook|luisterboek/i.test(s.title)).map((s) => s.key);
	if (!sectionIds.length) return;
	if (extSync.finishedAt) resetExtSync(); // a finished run starts over (new artists, new photos)
	worker = new Worker(new URL('./extSync.worker.ts', import.meta.url), { type: 'module' });
	worker.onmessage = (e: MessageEvent<SyncMsg>) => onMsg(e.data);
	worker.onerror = (e) => {
		extSync.error = e.message || 'Worker-fout';
		stop();
	};
	extSync.running = true;
	extSync.error = '';
	extSync.waiting = '';
	t0 = performance.now();
	n0 = extSync.done;
	void keepAwake(true);
	worker.postMessage({
		type: 'start',
		baseUri: a.baseUri,
		plexToken: a.accessToken,
		accountToken: session.token,
		clientId: getClientId(),
		sectionIds,
		viaProxy: import.meta.env.PROD,
		from: extSync.done
	} satisfies SyncStart);
}

function stop() {
	worker?.terminate();
	worker = null;
	extSync.running = false;
	extSync.current = '';
	extSync.waiting = '';
	void keepAwake(false);
	persist();
}

/** Pause: lets the worker store what it has, then ends it. */
export function stopExtSync(): void {
	if (!worker) return;
	worker.postMessage({ type: 'stop' });
	extSync.waiting = 'Stoppen…';
	// The worker answers 'done' after its last flush; terminate anyway if it hangs.
	setTimeout(() => worker && stop(), 30000);
}

export function startExtFill(): void {
	const a = session.active;
	if (extSync.running || extFill.running || !a || !session.token) return;
	const sectionIds = library.sections.filter((s) => !/audiobook|luisterboek/i.test(s.title)).map((s) => s.key);
	if (!sectionIds.length) return;
	Object.assign(extFill, { running: true, done: 0, total: 0, found: 0, stored: 0, finishedAt: 0, current: '', error: '' });
	const end = (error = '') => {
		fillWorker?.terminate();
		fillWorker = null;
		Object.assign(extFill, { running: false, current: '', error, finishedAt: error ? 0 : Date.now() });
		void keepAwake(false);
	};
	fillWorker = new Worker(new URL('./extSync.worker.ts', import.meta.url), { type: 'module' });
	fillWorker.onerror = (e) => end(e.message || 'Worker-fout');
	fillWorker.onmessage = (e: MessageEvent<SyncMsg>) => {
		const m = e.data;
		if (m.type === 'total') extFill.total = m.total;
		else if (m.type === 'item') {
			extFill.done = m.index + 1;
			extFill.current = m.name;
			if (m.wide) extFill.found++;
		} else if (m.type === 'stored') extFill.stored += m.count;
		else if (m.type === 'done') end();
		else if (m.type === 'error') end(m.message);
	};
	void keepAwake(true);
	fillWorker.postMessage({
		type: 'start',
		mode: 'fill',
		baseUri: a.baseUri,
		plexToken: a.accessToken,
		accountToken: session.token,
		clientId: getClientId(),
		sectionIds,
		viaProxy: import.meta.env.PROD,
		from: 0
	} satisfies SyncStart);
}

export function stopExtFill(): void {
	fillWorker?.postMessage({ type: 'stop' });
}

export function resetExtSync(): void {
	Object.assign(extSync, { done: 0, total: 0, wide: 0, photo: 0, bio: 0, stored: 0, finishedAt: null, error: '' });
	persist();
}

function onMsg(m: SyncMsg) {
	switch (m.type) {
		case 'total':
			extSync.total = m.total;
			break;
		case 'item':
			extSync.done = m.index + 1;
			extSync.current = m.name;
			extSync.waiting = '';
			if (m.wide) extSync.wide++;
			if (m.photo) extSync.photo++;
			if (m.bio) extSync.bio++;
			if (extSync.done > n0) extSync.msPerItem = (performance.now() - t0) / (extSync.done - n0);
			if (extSync.done % 10 === 0) persist();
			break;
		case 'stored':
			extSync.stored += m.count;
			persist();
			break;
		case 'wait':
			extSync.waiting = `${m.reason}, ${m.seconds} s wachten…`;
			break;
		case 'done':
			if (!m.stopped) extSync.finishedAt = Date.now();
			stop();
			break;
		case 'error':
			extSync.error = m.message;
			stop();
			break;
	}
}
