// Studio fonts (self-hosted from @fontsource, no CDN), registered with the FontFace API instead of
// CSS @font-face: SvelteKit attaches the CSS of dynamic imports to the root layout, so @font-face
// in a stylesheet would also load in the Tesla look — and the Tesla --font starts with 'Inter'.
// Own family names ("Teslaplex …") keep the Tesla look from ever picking these up, even after
// switching looks without a reload. Latin + Latin Extended only (covers Dutch and most artist names).

import inter400 from '@fontsource/inter/files/inter-latin-400-normal.woff2?url';
import inter500 from '@fontsource/inter/files/inter-latin-500-normal.woff2?url';
import inter600 from '@fontsource/inter/files/inter-latin-600-normal.woff2?url';
import interX400 from '@fontsource/inter/files/inter-latin-ext-400-normal.woff2?url';
import interX500 from '@fontsource/inter/files/inter-latin-ext-500-normal.woff2?url';
import interX600 from '@fontsource/inter/files/inter-latin-ext-600-normal.woff2?url';
import grotesk700 from '@fontsource/space-grotesk/files/space-grotesk-latin-700-normal.woff2?url';
import groteskX700 from '@fontsource/space-grotesk/files/space-grotesk-latin-ext-700-normal.woff2?url';

const LATIN =
	'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD';
const LATIN_EXT =
	'U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF';

const FACES: [family: string, url: string, weight: string, range: string][] = [
	['Teslaplex Inter', inter400, '400', LATIN],
	['Teslaplex Inter', inter500, '500', LATIN],
	['Teslaplex Inter', inter600, '600', LATIN],
	['Teslaplex Inter', interX400, '400', LATIN_EXT],
	['Teslaplex Inter', interX500, '500', LATIN_EXT],
	['Teslaplex Inter', interX600, '600', LATIN_EXT],
	['Teslaplex Grotesk', grotesk700, '700', LATIN],
	['Teslaplex Grotesk', groteskX700, '700', LATIN_EXT]
];

let done = false;

/** Register the Studio fonts (once). The browser downloads a file only when text needs it. */
export function loadStudioFonts(): void {
	if (done || typeof document === 'undefined' || !('fonts' in document) || typeof FontFace === 'undefined') return;
	done = true;
	for (const [family, url, weight, unicodeRange] of FACES) {
		try {
			document.fonts.add(new FontFace(family, `url(${url}) format('woff2')`, { weight, unicodeRange, display: 'swap' }));
		} catch {
			/* fall back to the system font */
		}
	}
}
