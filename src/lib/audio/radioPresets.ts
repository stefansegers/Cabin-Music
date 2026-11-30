// Radio-modus presets: ALL tuning lives here, as plain data. Change a number, rebuild, done.
//
// The chain (radioChain.ts), in order:
//   1. norm      — per-song normalize BEFORE anything else: Plex's measured loudness of the song
//                  (LUFS, from its loudness analysis) → a fixed gain that brings it to norm.targetDb.
//                  A loud 1999 master (-9 LUFS) goes down 5 dB, a quiet vinyl rip (-15) up 1 dB.
//   2. rider     — a slow level rider (AGC) for what's left: measures the loudness over the last
//                  few seconds and nudges the gain within a small range. Never boosts before it has
//                  heard ~1 s of the song (a quiet intro must not set up a loud chorus), cuts faster
//                  than it boosts, and starts over on every new song and after every seek.
//   3. multiband — Linkwitz-Riley crossover + a Tone.Compressor per band (low / mid / high)
//   4. eq        — a gain per band of that same split: a little extra low end and "air" up top
//   5. makeupDb  — net make-up gain after the multiband
//   6. limiter   — Tone.Limiter (hard knee) with its ceiling at limiter.ceilingDb, then a soft-clip
//                  safety net (4× oversampled) that is linear up to clip.kneeDb and never passes
//                  clip.maxDb.
//
// Why it was rebuilt (2026-11-30, "I Want It That Way" distorted on Radio and Max): there was no
// per-song normalize, only the rider, and the rider boosted the quiet intro to its maximum (+9/+12 dB)
// and then took ~30 s to come back down, so the loud chorus hit the multiband 10-16 dB too hot. On
// top of that every preset aimed at ~-7.5 LUFS out, so the limiter worked all the time (3 dB on
// average, 60 ms release: audible distortion in the low end) and the clipper rounded off ~10 000
// samples per song, leaving true peaks at +1.3 dBFS. Now the song arrives at the right level, the
// output aims at ~-11 LUFS (about as loud as a typical CD with Radio-modus off), and the limiter
// only catches peaks.
//
// Measured (offline render in Chromium, BS.1770, after this change) — see the commit message of
// "Radio-modus: re-tune presets" for the full table.
//
// Gain staging: Chrome's compressor secretly adds make-up gain of its own; radioChain.ts cancels it,
// so eq.*Db is the tonal change you hear and makeupDb is the real net boost.
//
// Units: dB, seconds, Hz. Ratios are N:1. Knee is dB (soft-knee width above the threshold).
// Browser limits (out-of-range values are clamped): threshold -100…0, ratio 1…20, knee 0…40,
// attack 0…1 s, release 0…1 s.

export type CompSettings = {
	threshold: number;
	ratio: number;
	attack: number;
	release: number;
	knee: number;
};

export type NormSettings = {
	targetDb: number; // loudness every song is brought to before the chain (LUFS) — the "input trim"
	maxBoostDb: number; // never turn a quiet song up more than this
	maxCutDb: number; // never turn a loud song down more than this
};

export type RiderSettings = {
	windowS: number; // loudness is the average over this many seconds
	maxBoostDb: number; // on top of the normalize: small range, the normalize did the big step
	maxCutDb: number;
	boostTimeS: number; // time constant when turning up (slow: no pumping)
	cutTimeS: number; // time constant when turning down (faster: a loud part must not slam the chain)
};

export type LimiterSettings = {
	ceilingDb: number; // limiter threshold (dBFS)
	attack: number; // s
	release: number; // s — long enough not to wobble the gain within one bass cycle
};

export type ClipSettings = {
	kneeDb: number; // the safety clipper is exactly linear up to here (dBFS)
	maxDb: number; // …and never outputs more than this (dBFS)
};

export type RadioPreset = {
	label: string;
	norm: NormSettings;
	rider: RiderSettings;
	multiband: {
		lowFrequency: number; // crossover low ↔ mid
		highFrequency: number; // crossover mid ↔ high
		low: CompSettings;
		mid: CompSettings;
		high: CompSettings;
	};
	eq: { lowDb: number; midDb: number; highDb: number };
	makeupDb: number;
	limiter: LimiterSettings;
	clip: ClipSettings;
};

export type RadioPresetId = 'licht' | 'radio' | 'max';
export const RADIO_PRESET_IDS: RadioPresetId[] = ['licht', 'radio', 'max'];

/** The end of the chain, the same for every preset (each preset can override it). */
const LIMITER: LimiterSettings = {
	ceilingDb: -2, // 2 dB below full scale: room for what a 20:1 compressor lets through
	attack: 0.002, // fast (Chrome's compressor also looks 6 ms ahead, built in)
	release: 0.2 // was 0.06: that short a release modulates the bass waveform (= distortion)
};
const CLIP: ClipSettings = {
	kneeDb: -1.2, // linear up to -1.2 dBFS: in normal playback it never touches the music
	maxDb: -0.8 // ceiling of the curve; the 4× oversampling filter rings up to ~0.3 dB above it
};

export const RADIO_PRESETS: Record<RadioPresetId, RadioPreset> = {
	// Licht: barely audible. Songs are evened out (normalize + a calm rider), the multiband hardly
	// touches anything and the EQ is a hint.
	licht: {
		label: 'Licht',
		norm: { targetDb: -14, maxBoostDb: 6, maxCutDb: 12 }, // input level the chain is tuned for
		rider: { windowS: 3, maxBoostDb: 3, maxCutDb: 4, boostTimeS: 2, cutTimeS: 1 }, // gentle range
		multiband: {
			lowFrequency: 200,
			highFrequency: 4000,
			low: { threshold: -16, ratio: 1.5, attack: 0.03, release: 0.3, knee: 10 }, // barely
			mid: { threshold: -16, ratio: 1.4, attack: 0.02, release: 0.25, knee: 10 },
			high: { threshold: -18, ratio: 1.5, attack: 0.01, release: 0.2, knee: 10 }
		},
		eq: { lowDb: 0.5, midDb: 0, highDb: 0.5 }, // a hint (was the same)
		makeupDb: 3.5, // was 7 → output ~-11 LUFS
		limiter: LIMITER,
		clip: CLIP
	},

	// Radio: dense and even — the broadcast feel — but clean. The multiband holds each band in place,
	// a little more low end and top.
	radio: {
		label: 'Radio',
		norm: { targetDb: -14, maxBoostDb: 6, maxCutDb: 12 },
		rider: { windowS: 3, maxBoostDb: 4, maxCutDb: 6, boostTimeS: 1.5, cutTimeS: 0.6 }, // was ±9/8, 3 s
		multiband: {
			lowFrequency: 180,
			highFrequency: 4000,
			low: { threshold: -22, ratio: 3, attack: 0.02, release: 0.25, knee: 8 }, // unchanged
			mid: { threshold: -22, ratio: 2.5, attack: 0.015, release: 0.2, knee: 8 },
			high: { threshold: -24, ratio: 3, attack: 0.005, release: 0.12, knee: 8 }
		},
		eq: { lowDb: 1.5, midDb: 0, highDb: 1.5 }, // was 2 / 0 / 2: less bass = more headroom
		makeupDb: 6.5, // was 10.5 → output ~-11 LUFS
		limiter: LIMITER,
		clip: CLIP
	},

	// Max (538): the most "radio" — the density comes from a heavy, fast multiband (it may pump on
	// dynamic music: that's the sound), NOT from slamming the limiter. Smaller bass boost than before.
	max: {
		label: 'Max (538)',
		norm: { targetDb: -14, maxBoostDb: 6, maxCutDb: 12 },
		rider: { windowS: 3, maxBoostDb: 5, maxCutDb: 6, boostTimeS: 1.5, cutTimeS: 0.5 }, // was ±12/10, 2 s
		multiband: {
			lowFrequency: 150,
			highFrequency: 4500,
			low: { threshold: -28, ratio: 5, attack: 0.012, release: 0.18, knee: 6 }, // release 0.15 → 0.18: steadier bass
			mid: { threshold: -26, ratio: 4, attack: 0.008, release: 0.12, knee: 6 },
			high: { threshold: -28, ratio: 5, attack: 0.003, release: 0.08, knee: 6 }
		},
		eq: { lowDb: 2.5, midDb: -1, highDb: 2.5 }, // was 4 / -1 / 3.5
		makeupDb: 10, // was 14.5 → output ~-11 LUFS
		limiter: LIMITER,
		clip: CLIP
	}
};

/** Assumed loudness (LUFS) of a song while Plex's measurement hasn't arrived (or doesn't exist):
 *  that of a loud modern master, so an unknown song can only start too soft, never too hot. */
export const ASSUMED_LOUDNESS_DB = -9;

/** Rider: below this loudness (dB) it holds still — pauses, fades, silence between songs must not be
 *  turned up. */
export const RIDER_GATE_DB = -40;
/** Rider: never boosts until it has heard this much of a song (s). */
export const RIDER_LEARN_S = 1;
/** Rider measurement rate (ms). */
export const RIDER_TICK_MS = 100;

/** Length of every on/off crossfade and preset change (seconds). */
export const RAMP_S = 0.08;
