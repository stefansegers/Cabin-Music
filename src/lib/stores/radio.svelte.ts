// Radio-modus: routes the music <audio> element through a compressor/limiter chain (radioChain.ts)
// so everything sounds even, dense and loud, like a commercial radio station. Persisted to
// cabin.radio. Off by default.
//
// How it hooks into playback without ever breaking it:
//  - Audio comes straight from Plex (another origin). Web Audio may only process it when the
//    element loaded it with CORS, so while Radio-modus is wanted the element gets
//    crossOrigin="anonymous". If Plex turns out not to allow that, the first load fails; it is
//    retried at once without CORS and Radio-modus marks itself unavailable (plain playback goes on).
//  - The element is tapped (createMediaElementSource, once per element: it can't be undone) only
//    after a load succeeded WITH CORS, and only once the AudioContext is running (needs a tap: it is
//    started from the play button / the Radio-modus toggle). Tapping a non-CORS load would be silent.
//  - Anything that fails before the tap leaves the element untouched and logs to the console.
//  - "Off" after the tap is a true bypass inside the graph (see radioChain.ts).

import { readJSON, writeJSON } from '$lib/plex/storage';
import { STORAGE_PREFIX } from '$lib/plex/config';
import { logEvent } from '$lib/stores/debug.svelte';
import { RADIO_PRESETS, RADIO_PRESET_IDS, type RadioPresetId } from '$lib/audio/radioPresets';
import type { RadioChain } from '$lib/audio/radioChain';

const KEY = STORAGE_PREFIX + 'radio';

/** off: not wanted · waiting: wanted, starts with the next play/track · active: processing ·
 *  unavailable: this browser/server can't do it (plain playback continues). */
export type RadioStatus = 'off' | 'waiting' | 'active' | 'unavailable';

function load(): { on: boolean; preset: RadioPresetId } {
	const v = readJSON<{ on?: unknown; preset?: unknown } | null>(KEY, null);
	const preset = RADIO_PRESET_IDS.includes(v?.preset as RadioPresetId) ? (v!.preset as RadioPresetId) : 'radio';
	return { on: v?.on === true, preset };
}
const saved = load();

export const radio = $state({
	on: saved.on,
	preset: saved.preset,
	status: (saved.on ? 'waiting' : 'off') as RadioStatus,
	reason: '' // why it is unavailable, shown in Settings
});

let el: HTMLAudioElement | null = null;
let reloadCurrent: (() => void) | null = null;
let ctx: AudioContext | null = null;
let chain: RadioChain | null = null;
let chainLoading: Promise<RadioChain | null> | null = null;
let tapped = false; // createMediaElementSource done (permanent for this element)
let cleanLoad = false; // the element's current media was loaded same-origin or with CORS
let corsProven = false; // a cross-origin load with CORS has succeeded this session
let corsRetrying = false; // the current load is the no-CORS retry of a failed CORS load
let retryUrl = '';
let broken = false; // unavailable for the rest of the session

function persist() {
	writeJSON(KEY, { on: radio.on, preset: radio.preset });
}

function crossOrigin(url: string): boolean {
	try {
		return new URL(url, location.href).origin !== location.origin && /^https?:/.test(url);
	} catch {
		return false;
	}
}

function unavailable(reason: string, err?: unknown) {
	broken = true;
	radio.status = 'unavailable';
	radio.reason = reason;
	if (err) console.error('[radio-modus]', reason, err);
	else console.warn('[radio-modus]', reason);
	logEvent(`radio-modus unavailable: ${reason}`);
	applyCorsAttr();
}

/** CORS is requested only while it can be used: Radio-modus wanted, or the element already tapped
 *  (a tapped element must keep CORS, or a later track would play silently). */
function applyCorsAttr() {
	if (!el) return;
	const want = tapped || (radio.on && !broken);
	if (want) el.crossOrigin = 'anonymous';
	else el.removeAttribute('crossorigin');
}

function refreshStatus() {
	if (broken) return;
	if (!radio.on) radio.status = 'off';
	else radio.status = tapped && chain ? 'active' : 'waiting';
}

/** Called once by the player for its music element, before its first src. `reload` restarts the
 *  current track at its position (used when Radio-modus is switched on mid-track without CORS). */
export function bindRadio(a: HTMLAudioElement, reload: () => void): void {
	el = a;
	reloadCurrent = reload;
	if (typeof window === 'undefined' || !('AudioContext' in window)) {
		if (radio.on) unavailable('this browser has no Web Audio');
		else broken = true;
		return;
	}
	applyCorsAttr();
	a.addEventListener('loadstart', () => {
		const src = a.currentSrc || a.src;
		cleanLoad = !crossOrigin(src) || a.crossOrigin === 'anonymous';
		if (corsRetrying && src !== retryUrl) {
			// Moved on to another track before the retry answered: no verdict, ask for CORS again.
			corsRetrying = false;
			applyCorsAttr();
		}
	});
	a.addEventListener('loadedmetadata', () => {
		const src = a.currentSrc || a.src;
		if (corsRetrying) {
			// The same URL plays without CORS but not with it: Plex doesn't allow this origin.
			corsRetrying = false;
			unavailable('Plex sends no CORS header for this site');
			return;
		}
		if (cleanLoad && crossOrigin(src) && !corsProven) {
			corsProven = true;
			logEvent('radio-modus: Plex allows CORS');
		}
	});
	a.addEventListener('playing', () => void maybeTap());
	a.addEventListener('play', () => {
		if (tapped && ctx && ctx.state !== 'running') void ctx.resume().catch(() => {});
	});
}

/** The player's error handler asks this first. True = retry the same URL without CORS (the failure
 *  may be Plex refusing CORS); the caller then reloads `url`. */
export function radioCorsRetry(a: HTMLAudioElement, url: string): boolean {
	if (corsRetrying) {
		// The no-CORS retry failed too: it was a real error, not CORS. Back to normal.
		corsRetrying = false;
		applyCorsAttr();
		return false;
	}
	if (tapped || corsProven || a.crossOrigin !== 'anonymous' || !crossOrigin(url)) return false;
	corsRetrying = true;
	retryUrl = url;
	a.removeAttribute('crossorigin');
	logEvent('radio-modus: load failed with CORS — retrying without');
	return true;
}

/** Call from every user-initiated play (and the Radio-modus toggle): browsers only let an
 *  AudioContext start inside a tap. Cheap no-op when Radio-modus is off. */
export function radioGesture(): void {
	if (!radio.on || broken || !el) return;
	try {
		if (!ctx) {
			ctx = new AudioContext({ latencyHint: 'balanced' });
			ctx.addEventListener('statechange', () => {
				// Keep the graph running while music plays (a tapped element has no other way out).
				if (ctx && ctx.state !== 'running' && tapped && el && !el.paused) void ctx.resume().catch(() => {});
				if (ctx?.state === 'running') void maybeTap();
			});
		}
		if (ctx.state !== 'running') void ctx.resume().catch(() => {});
		void getChain(); // start loading Tone.js now, so the tap is instant
	} catch (e) {
		unavailable('could not start Web Audio', e);
	}
}

function getChain(): Promise<RadioChain | null> {
	if (chain) return Promise.resolve(chain);
	if (!chainLoading) {
		chainLoading = import('$lib/audio/radioChain')
			.then((m) => {
				if (!ctx) return null;
				chain = new m.RadioChain(ctx);
				return chain;
			})
			.catch((e) => {
				unavailable('could not load the audio chain', e);
				return null;
			});
	}
	return chainLoading;
}

/** Route the element through the chain, when everything is ready. */
async function maybeTap(): Promise<void> {
	if (tapped || broken || !radio.on || !el || !ctx) return;
	if (!cleanLoad) {
		// Playing media loaded without CORS (it started before Radio-modus was on): the next track,
		// or the reload asked for in setRadioOn, brings a CORS load.
		return;
	}
	if (ctx.state !== 'running') return; // statechange → running calls back here
	const c = await getChain();
	if (!c || tapped || broken || !radio.on || !cleanLoad || !el) return;
	try {
		const src = ctx.createMediaElementSource(el);
		tapped = true;
		try {
			src.connect(c.input);
			c.output.connect(ctx.destination);
		} catch (e) {
			// Never leave a tapped element silent: straight to the speakers.
			src.connect(ctx.destination);
			unavailable('could not connect the audio chain', e);
			return;
		}
		c.setLoudness(songLoudness, true);
		c.setPreset(RADIO_PRESETS[radio.preset]);
		logEvent(`radio-modus on (${radio.preset})`);
		refreshStatus();
	} catch (e) {
		unavailable('could not tap the audio element', e);
	}
}

export function setRadioOn(on: boolean): void {
	radio.on = on;
	persist();
	if (broken) return;
	applyCorsAttr();
	refreshStatus();
	if (!on) {
		chain?.setPreset(null);
		if (tapped) logEvent('radio-modus off (bypass)');
		return;
	}
	radioGesture(); // the toggle is a tap: start the AudioContext now
	fetchLoudness();
	if (tapped) {
		chain?.setLoudness(songLoudness, true);
		chain?.setPreset(RADIO_PRESETS[radio.preset]);
		logEvent(`radio-modus on (${radio.preset})`);
	} else if (el && (el.currentSrc || el.src) && !cleanLoad) {
		// The current track was loaded without CORS: reload it (same spot) so it can be processed.
		reloadCurrent?.();
	} else void maybeTap();
}

export function toggleRadio(): void {
	setRadioOn(!radio.on);
}

export function setRadioPreset(p: RadioPresetId): void {
	radio.preset = p;
	persist();
	if (radio.on && tapped) {
		chain?.setPreset(RADIO_PRESETS[p]);
		logEvent(`radio-modus preset ${p}`);
	}
}

// Per-song normalize: the player tells which song plays (radioSong); its loudness comes from Plex's
// loudness analysis (fetched by the caller, often cached already). Album mode (a gapless stream)
// uses the album's loudness, so a gapless album or mix CD keeps its own dynamics between tracks.
let songLoudness: number | null = null;
let songKey = '';
let songFetch: (() => Promise<number | null>) | null = null;
let fetched = ''; // song whose loudness was asked for

/** A new song starts (or, in a gapless stream, the next track of it). `loudness` resolves to Plex's
 *  measurement in LUFS, or null. Only fetched while Radio-modus is on. */
export function radioSong(key: string, loudness: () => Promise<number | null>): void {
	if (key === songKey) return;
	songKey = key;
	songLoudness = null;
	songFetch = loudness;
	fetched = '';
	chain?.setLoudness(null, true); // until the measurement is in: assume a loud master
	fetchLoudness();
}

function fetchLoudness() {
	if (!radio.on || broken || !songFetch || fetched === songKey) return;
	const key = (fetched = songKey);
	void songFetch()
		.catch(() => null)
		.then((l) => {
			if (songKey !== key) return;
			songLoudness = l;
			chain?.setLoudness(l, false);
		});
}

/** The listener jumped within the song: the rider measures afresh. */
export function radioSeeked(): void {
	chain?.seeked();
}

export type RadioMeter = {
	reduction: number; // multiband (busiest band) + limiter gain reduction (dB ≥ 0)
	limiter: number; // limiter alone (dB ≥ 0)
	agc: number; // rider (dB, + = up)
	input: number; // normalize + rider: gain before the chain (dB)
	peak: number; // output peak over the last ~0.17 s (dBFS, -Infinity = silent)
};

/** For the Settings meter. Zeros (peak -Infinity) when not processing. */
export function radioMeter(): RadioMeter {
	if (!tapped || !radio.on || !chain) return { reduction: 0, limiter: 0, agc: 0, input: 0, peak: -Infinity };
	return {
		reduction: chain.reductionDb(),
		limiter: chain.limiterDb(),
		agc: chain.agcDb(),
		input: chain.inputGainDb(),
		peak: chain.outputPeakDb()
	};
}
