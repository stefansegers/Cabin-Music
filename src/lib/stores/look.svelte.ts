// Uiterlijk (look): which UI is loaded — "tesla" (the touch UI built for the car, also used on
// phones/tablets) or "studio" (the richer desktop UI). Per device, persisted to cabin.look.
// Applied as <html data-look="…"> (also pre-painted in app.html — keep resolve() in sync there).
//
// "auto" resolves to Tesla on the car and on touch devices, Studio on a desktop with a mouse:
//  - user agent contains "Tesla" or "QtCarBrowser" → tesla
//  - otherwise Studio only when the main pointer is a mouse/trackpad ((hover: hover) and
//    (pointer: fine)). Recent car firmware no longer sends a Tesla UA token (see scale.svelte.ts),
//    and the car's screen is a coarse touch pointer — so the car still gets the Tesla look.
//
// Testing: ?look=tesla / ?look=studio in the URL overrides the setting for this browser tab (kept
// in sessionStorage so in-app navigation and reloads keep it); ?look=auto drops the override.

import { readJSON, writeJSON } from '$lib/plex/storage';
import { STORAGE_PREFIX } from '$lib/plex/config';
import { applyScale } from './scale.svelte';
import { applyAccent } from './studioPrefs.svelte';

export type LookChoice = 'auto' | 'tesla' | 'studio';
export type ResolvedLook = 'tesla' | 'studio';

const KEY = STORAGE_PREFIX + 'look';
const OVERRIDE_KEY = STORAGE_PREFIX + 'lookOverride'; // sessionStorage: per tab

function valid(v: unknown): v is LookChoice {
	return v === 'auto' || v === 'tesla' || v === 'studio';
}

function readOverride(): ResolvedLook | null {
	if (typeof window === 'undefined') return null;
	try {
		const q = new URLSearchParams(location.search).get('look');
		if (q === 'tesla' || q === 'studio') {
			sessionStorage.setItem(OVERRIDE_KEY, q);
			return q;
		}
		if (q === 'auto') {
			sessionStorage.removeItem(OVERRIDE_KEY);
			return null;
		}
		const s = sessionStorage.getItem(OVERRIDE_KEY);
		return s === 'tesla' || s === 'studio' ? s : null;
	} catch {
		return null;
	}
}

/** What "auto" means on this device. */
export function autoLook(): ResolvedLook {
	if (typeof navigator === 'undefined') return 'tesla';
	if (/Tesla|QtCarBrowser/.test(navigator.userAgent)) return 'tesla';
	const desktop =
		typeof window !== 'undefined' &&
		!!window.matchMedia &&
		window.matchMedia('(hover: hover) and (pointer: fine)').matches;
	return desktop ? 'studio' : 'tesla';
}

const saved = readJSON<LookChoice>(KEY, 'auto');

export const look = $state({
	choice: (valid(saved) ? saved : 'auto') as LookChoice,
	override: readOverride(),
	resolved: 'tesla' as ResolvedLook
});

function resolve(): ResolvedLook {
	if (look.override) return look.override;
	return look.choice === 'auto' ? autoLook() : look.choice;
}

// Resolve right away, so the first render already picks the right shell.
look.resolved = resolve();

function apply(): void {
	look.resolved = resolve();
	if (typeof document !== 'undefined') {
		document.documentElement.dataset.look = look.resolved;
		applyScale(); // Studio is laid out in px; the Display size setting is for the Tesla look
		applyAccent(look.resolved === 'studio');
	}
}

export function setLook(choice: LookChoice): void {
	look.choice = choice;
	writeJSON(KEY, choice);
	// Choosing explicitly in Settings ends a ?look= test override in this tab.
	look.override = null;
	try {
		sessionStorage.removeItem(OVERRIDE_KEY);
	} catch {
		/* ignore */
	}
	apply();
}

export function initLook(): void {
	apply();
}

export const isStudio = (): boolean => look.resolved === 'studio';
