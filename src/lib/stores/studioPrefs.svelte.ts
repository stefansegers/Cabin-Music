// Studio-only preferences, per device: accent colour and which artist-info blocks show.
// Persisted to cabin.accent (also read pre-paint in app.html) and cabin.studioInfo.

import { readJSON, writeJSON } from '$lib/plex/storage';
import { STORAGE_PREFIX } from '$lib/plex/config';

export const ACCENTS = [
	{ id: '#E8B04B', label: 'Amber' },
	{ id: '#5B9BFF', label: 'Blauw' },
	{ id: '#4FD1A5', label: 'Groen' },
	{ id: '#F2F2F0', label: 'Wit' }
] as const;
export const ACCENT_DEFAULT = ACCENTS[0].id;

const ACCENT_KEY = STORAGE_PREFIX + 'accent';
const INFO_KEY = STORAGE_PREFIX + 'studioInfo';

function loadAccent(): string {
	const v = readJSON<string>(ACCENT_KEY, ACCENT_DEFAULT);
	return ACCENTS.some((a) => a.id === v) ? v : ACCENT_DEFAULT;
}
const info = readJSON<{ hero?: unknown; bio?: unknown; credits?: unknown; queue?: unknown } | null>(INFO_KEY, null);

export const studioPrefs = $state({
	accent: loadAccent(),
	showHero: info?.hero !== false,
	showBio: info?.bio !== false,
	showCredits: info?.credits !== false,
	/** Now Playing: the Up next panel beside the song (open unless closed). */
	showQueue: info?.queue !== false
});

/** Set --accent on <html> for the Studio look; the Tesla look keeps its own red. */
export function applyAccent(studio: boolean): void {
	if (typeof document === 'undefined') return;
	const s = document.documentElement.style;
	if (studio) s.setProperty('--accent', studioPrefs.accent);
	else s.removeProperty('--accent');
}

export function setAccent(id: string): void {
	studioPrefs.accent = id;
	writeJSON(ACCENT_KEY, id);
	applyAccent(true);
}

export function setInfo(k: 'showHero' | 'showBio' | 'showCredits' | 'showQueue', on: boolean): void {
	studioPrefs[k] = on;
	writeJSON(INFO_KEY, {
		hero: studioPrefs.showHero,
		bio: studioPrefs.showBio,
		credits: studioPrefs.showCredits,
		queue: studioPrefs.showQueue
	});
}
