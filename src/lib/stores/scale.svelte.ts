// Display size: one multiplier for the UI. Layout lengths are rem, so scaling the root font-size
// scales them; vw/vh lengths are left alone on purpose (browser zoom never changed their physical
// size), so this behaves like the browser zoom the car doesn't let you adjust.
// Why it exists: Tesla 2026.26 raised the browser's devicePixelRatio 1.0 → ~1.53 (no user control),
// inflating every px/rem length. Applied as <html style="font-size: N%"> (also pre-painted in
// app.html). Persisted to cabin.scale.
// Not CSS `zoom` / `transform: scale()`: both also scale vw/dvh (the 100dvh shells stop filling
// the screen and the vw clamps over-shrink), and transform re-anchors the fixed Now Playing overlay.

import { readJSON, writeJSON } from '$lib/plex/storage';
import { STORAGE_PREFIX } from '$lib/plex/config';

const KEY = STORAGE_PREFIX + 'scale';

// Keep the default + accepted range in sync with the pre-paint script in src/app.html.
// Default 65% ≈ 1/1.53 (Model 3/Y; S/X measure 1/1.56): restores the pre-2026.26 look on the car.
// Browsers still reporting dpr ≤ 1.25 (older firmware, plain desktop monitors) were never inflated,
// so they keep 100%.
// Phones (shortest screen side < 700 css px) and iPads/iPhones start at 100%: they were never
// zoomed like the car. ponytail: dpr can't tell the car's zoom from a Retina desktop (and the car
// has no UA token any more), so Retina Macs still default to 65% — pick another size in Settings.
function defaultScale(): number {
	if (typeof navigator === 'undefined' || typeof screen === 'undefined') return 1;
	const ua = navigator.userAgent;
	const ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
	const small = Math.min(screen.width, screen.height) < 700;
	if (ios || small) return 1;
	return devicePixelRatio > 1.25 ? 0.65 : 1;
}
export const SCALE_DEFAULT = defaultScale();
export const SCALES = [0.5, 0.55, 0.6, 0.65, 0.7, 0.75, 0.8, 0.9, 1];

function loadScale(): number {
	const saved = readJSON<number>(KEY, SCALE_DEFAULT);
	return SCALES.includes(saved) ? saved : SCALE_DEFAULT;
}

export const scale = $state({ value: loadScale() });

function apply(): void {
	if (typeof document !== 'undefined') {
		// The Studio look is sized in px for desktop screens: Display size applies to the Tesla look.
		const studio = document.documentElement.dataset.look === 'studio';
		document.documentElement.style.fontSize = (studio ? 1 : scale.value) * 100 + '%';
	}
}

/** Re-apply (the look changed). */
export function applyScale(): void {
	apply();
}

export function setScale(value: number): void {
	scale.value = value;
	writeJSON(KEY, value);
	apply();
}

/** Apply the saved scale on boot (app.html pre-paints it too). */
export function initScale(): void {
	apply();
}
