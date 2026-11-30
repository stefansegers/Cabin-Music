// Radio-modus presets: ALL tuning lives here, as plain data. Change a number, rebuild, done.
//
// The chain (radioChain.ts), in order:
//   1. agc       — a slow level rider: measures loudness and turns the gain up/down toward targetDb,
//                  so quiet and loud songs come out about equally loud (like a radio station's AGC)
//   2. multiband — Linkwitz-Riley crossover + a Tone.Compressor per band (low / mid / high)
//   3. eq        — a gain per band of that same split: extra low end and "air" up top
//   4. makeupDb  — net make-up gain after the multiband
//   5. limiter   — Tone.Limiter (hard knee), ceiling at ceilingDb, then a soft-clip safety net that
//                  catches its overshoots: output never goes above -0.2 dBFS
//
// Why the AGC is not a compressor: a Web Audio compressor reacts to PEAKS and its release is capped
// at 1 s. Measured on a loud and a quiet track (7.3 LU apart, both peaking near 0 dBFS), a slow
// low-ratio compressor left them 6.3 LU apart: it can't even out songs. The rider measures loudness.
//
// Gain staging: Chrome's compressor secretly adds make-up gain of its own; radioChain.ts cancels
// it, so eq.*Db is the tonal change you hear and makeupDb is the real net boost. The makeupDb values
// were set by measuring (offline render in Chromium, BS.1770 loudness, 2026-11-30, after the
// LR4 crossover fix):
//                         Off      Licht    Radio    Max
//   loud master (EDM)    -6.0     -6.4     -6.0     -5.7   LUFS   → level with Off (±0.4 dB)
//   quiet master (1980)  -13.3    -7.8     -7.4     -7.3   LUFS   → brought up ~6 dB
//   peaks                 0.0     -0.31 dBFS everywhere
//   stereo width (side/mid vs Off): Licht 0.0, Radio -0.6, Max -1.2 dB (the extra bass is mono)
// So the presets differ in character (density, punch, EQ), not in volume. Raise makeupDb for
// louder, lower it if a preset sounds louder than Off. See the meter in Settings.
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

export type AgcSettings = {
	targetDb: number; // loudness the rider aims for (K-weighted, ≈ LUFS short-term)
	maxBoostDb: number; // never turn up more than this (quiet intros, classical)
	maxCutDb: number; // never turn down more than this
	timeS: number; // how slowly it rides: larger = calmer, less "pumping" between parts of a song
};

export type RadioPreset = {
	label: string;
	agc: AgcSettings;
	multiband: {
		lowFrequency: number; // crossover low ↔ mid
		highFrequency: number; // crossover mid ↔ high
		low: CompSettings;
		mid: CompSettings;
		high: CompSettings;
	};
	eq: { lowDb: number; midDb: number; highDb: number };
	makeupDb: number;
	ceilingDb: number;
};

export type RadioPresetId = 'licht' | 'radio' | 'max';
export const RADIO_PRESET_IDS: RadioPresetId[] = ['licht', 'radio', 'max'];

export const RADIO_PRESETS: Record<RadioPresetId, RadioPreset> = {
	// Licht: subtle. A calm rider with a modest range evens out quiet vs loud songs; the multiband
	// barely touches anything and the EQ is a hint. Should not sound "processed".
	licht: {
		label: 'Licht',
		agc: { targetDb: -14, maxBoostDb: 6, maxCutDb: 6, timeS: 4 },
		multiband: {
			lowFrequency: 200,
			highFrequency: 4000,
			low: { threshold: -16, ratio: 1.5, attack: 0.03, release: 0.3, knee: 10 },
			mid: { threshold: -16, ratio: 1.4, attack: 0.02, release: 0.25, knee: 10 },
			high: { threshold: -18, ratio: 1.5, attack: 0.01, release: 0.2, knee: 10 }
		},
		eq: { lowDb: 0.5, midDb: 0, highDb: 0.5 },
		makeupDb: 7,
		ceilingDb: -1
	},

	// Radio: clearly denser and more even — the broadcast feel. The rider has more range, the
	// multiband holds each band in place, a bit more low end and top.
	radio: {
		label: 'Radio',
		agc: { targetDb: -14, maxBoostDb: 9, maxCutDb: 8, timeS: 3 },
		multiband: {
			lowFrequency: 180,
			highFrequency: 4000,
			low: { threshold: -22, ratio: 3, attack: 0.02, release: 0.25, knee: 8 },
			mid: { threshold: -22, ratio: 2.5, attack: 0.015, release: 0.2, knee: 8 },
			high: { threshold: -24, ratio: 3, attack: 0.005, release: 0.12, knee: 8 }
		},
		eq: { lowDb: 2, midDb: 0, highDb: 2 },
		makeupDb: 10.5,
		ceilingDb: -1
	},

	// Max (538): aggressive. Fast, heavy multiband, strong low end and sizzle, slammed into the
	// limiter. Dense and punchy; will pump on dynamic music — that's the sound.
	max: {
		label: 'Max (538)',
		agc: { targetDb: -14, maxBoostDb: 12, maxCutDb: 10, timeS: 2 },
		multiband: {
			lowFrequency: 150,
			highFrequency: 4500,
			low: { threshold: -28, ratio: 5, attack: 0.01, release: 0.15, knee: 6 },
			mid: { threshold: -26, ratio: 4, attack: 0.008, release: 0.12, knee: 6 },
			high: { threshold: -28, ratio: 5, attack: 0.003, release: 0.08, knee: 6 }
		},
		eq: { lowDb: 4, midDb: -1, highDb: 3.5 },
		makeupDb: 14.5,
		ceilingDb: -1
	}
};

/** The limiter's timing (shared by all presets): fast attack, release long enough not to distort bass. */
export const LIMITER = { attack: 0, release: 0.06 };

/** AGC: below this loudness (dB) the rider holds still — pauses, fades, silence between songs
 *  must not be turned up. */
export const AGC_GATE_DB = -40;
/** AGC measurement rate (ms). Slow on purpose; the rider moves over seconds anyway. */
export const AGC_TICK_MS = 100;

/** Length of every on/off crossfade and preset change (seconds). */
export const RAMP_S = 0.08;
