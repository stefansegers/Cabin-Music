// Radio-modus effect chain (Tone.js). Loaded on demand (dynamic import) the first time Radio-modus
// is used, so Tone.js never costs anything when the mode stays off.
//
//            ┌──────────────────────── dry (true bypass) ──────────────────────────┐
//   input ───┤                                                                      ├──► output
//            └─ norm → rider → multiband (+ eq per band) → makeup → limiter → trim → safety clip ─┬─ wet
//                  │      ▲                                                                       │
//                  └─ K-weighting → analyser (side chain: loudness for the rider)   output meter ◄┘
//
// norm is a fixed gain per song from Plex's loudness measurement (setLoudness); the rider only fixes
// what is left, within a few dB (see radioPresets.ts).
//
// The multiband is built here, NOT with Tone.MultibandCompressor/EQ3: their band split
// (Tone.MultibandSplit) uses 12 dB/oct filters that are summed back in phase opposition. Measured
// with all processing neutral, that cut -55 dB AT each crossover and -7…-17 dB around it (180 Hz and
// 4 kHz): a hollow, phasey, narrow-sounding image — twice over, as EQ3 split again. This uses a
// 4th-order Linkwitz-Riley crossover, whose bands add back up flat (the standard in broadcast
// processors and speakers), with one Tone.Compressor per band and the EQ as a gain per band.
//
//   rider ─┬─ LR4 low (f1) ── allpass (f2) ── comp low ── gain low ──┐
//          └─ LR4 high (f1) ─┬─ LR4 low (f2) ── comp mid ── gain mid ──┼─► sum
//                            └─ LR4 high (f2) ─ comp high ─ gain high ─┘
//   (the allpass gives the low band the same phase turn the other two get from the f2 split)
//
// "Off" ramps dry→1 / wet→0 and then DISCONNECTS the processing branch (and stops the rider), so
// the signal goes straight from input to output: not through a chain with neutral settings. All
// switches ramp (RAMP_S), so nothing clicks.

import { Context, setContext, connect, Compressor, Gain, Limiter } from 'tone';
import {
	ASSUMED_LOUDNESS_DB,
	RAMP_S,
	RIDER_GATE_DB,
	RIDER_LEARN_S,
	RIDER_TICK_MS,
	type CompSettings,
	type RadioPreset
} from './radioPresets';
import { autoMakeupDb } from './compressorCurve';

type RampableParam = {
	value: unknown;
	minValue: number;
	maxValue: number;
	linearRampTo: (v: number, t: number) => unknown;
	cancelScheduledValues: (t: number) => unknown;
};

const dbToGain = (db: number) => Math.pow(10, db / 20);
// Butterworth Q = 1/√2. Web Audio takes lowpass/highpass Q in dB (−3.01 dB), allpass Q linearly.
const BUTTERWORTH_Q_LINEAR = Math.SQRT1_2;
const BUTTERWORTH_Q_DB = 20 * Math.log10(Math.SQRT1_2);

type Band = { comp: Compressor; gain: GainNode };

export class RadioChain {
	readonly input: GainNode;
	readonly output: GainNode;
	private raw: BaseAudioContext;
	private dry: GainNode;
	private wet: GainNode;
	private norm: GainNode;
	private rider: GainNode;
	private sideIn: BiquadFilterNode;
	private analyser: AnalyserNode;
	private buf: Float32Array<ArrayBuffer>;
	private f1: BiquadFilterNode[] = []; // every filter tuned to the low/mid crossover
	private f2: BiquadFilterNode[] = []; // every filter tuned to the mid/high crossover
	private bands: { low: Band; mid: Band; high: Band };
	private makeup: Gain<'decibels'>;
	private limiter: Limiter;
	private limiterComp: Compressor;
	private trim: Gain<'decibels'>;
	private clip: WaveShaperNode;
	private outMeter: AnalyserNode;
	private outBuf: Float32Array<ArrayBuffer>;
	private preset: RadioPreset | null = null;
	private wetConnected = false;
	private unplugTimer: ReturnType<typeof setTimeout> | null = null;
	private tickTimer: ReturnType<typeof setInterval> | null = null;
	private blocks: number[] = []; // mean square of each measured block, the last windowS seconds
	private heard = 0; // blocks above the gate since the last reset
	private riderDb = 0;
	private loudness: number | null = null; // Plex's measurement of the current song (LUFS)
	private normDb = 0;
	private autoTick: boolean;

	/** `autoTick: false` lets a test drive the rider itself (offline rendering has no real time). */
	constructor(raw: BaseAudioContext, opts: { autoTick?: boolean } = {}) {
		this.raw = raw;
		this.autoTick = opts.autoTick !== false;
		// Tone runs on the SAME AudioContext as the <audio> element's source node. No look-ahead:
		// nothing here is scheduled, and a look-ahead would only delay every parameter change.
		setContext(new Context({ context: raw, lookAhead: 0, updateInterval: 0.25 } as never));

		this.input = raw.createGain();
		this.output = raw.createGain();
		this.dry = raw.createGain();
		this.wet = raw.createGain();
		this.dry.gain.value = 1;
		this.wet.gain.value = 0;
		this.input.connect(this.dry).connect(this.output);
		this.wet.connect(this.output);

		// Per-song normalize, then the rider gain, and the K-weighted (BS.1770) loudness side chain
		// that steers the rider (it hears the song after the normalize).
		this.norm = raw.createGain();
		this.rider = raw.createGain();
		this.norm.connect(this.rider);
		this.sideIn = raw.createBiquadFilter();
		this.sideIn.type = 'highshelf';
		this.sideIn.frequency.value = 1682;
		this.sideIn.gain.value = 4;
		const hp = raw.createBiquadFilter();
		hp.type = 'highpass';
		hp.frequency.value = 38;
		hp.Q.value = 0.5;
		this.analyser = raw.createAnalyser();
		this.analyser.fftSize = 2048;
		this.buf = new Float32Array(this.analyser.fftSize);
		this.sideIn.connect(hp).connect(this.analyser);
		this.norm.connect(this.sideIn);

		this.makeup = new Gain(0, 'decibels');
		this.bands = this.buildMultiband(raw); // feeds this.makeup, so it comes after it
		this.limiter = new Limiter(-2);
		// Tone.Limiter is a Compressor with Tone's default 30 dB soft knee, which makes it a gentle
		// compressor rather than a ceiling. Its input IS that compressor: make the knee hard.
		// (Attack/release come from the preset.)
		this.limiterComp = this.limiter.input as unknown as Compressor;
		this.limiterComp.knee.value = 0;
		this.trim = new Gain(0, 'decibels');
		// Safety net after the limiter. A Web Audio "limiter" is a 20:1 compressor, so a hard-driven
		// transient still overshoots its ceiling. This curve is exactly linear up to clip.kneeDb and
		// only rounds off what gets past it, never above clip.maxDb. Oversampled 4×, so the rounding
		// adds no aliasing and no peaks between the samples (without it, measured true peaks reached
		// +1.3 dBFS: those clip later on, when the OS resamples to 48 kHz or in the DAC).
		this.clip = raw.createWaveShaper();
		this.clip.oversample = '4x';
		this.setClip(-1, -0.6);
		// Output peak meter (Settings). 8192 samples ≈ 0.17 s: longer than the meter's poll interval,
		// so no peak slips between two reads.
		this.outMeter = raw.createAnalyser();
		this.outMeter.fftSize = 8192;
		this.outBuf = new Float32Array(this.outMeter.fftSize);

		this.makeup.chain(this.limiter, this.trim);
		this.trim.connect(this.clip);
		this.clip.connect(this.wet);
		this.clip.connect(this.outMeter);
	}

	/** Turn processing on with this preset (ramped), or off (null): a ramp to the dry path, then the
	 *  processing branch is unplugged and the rider stops. */
	setPreset(p: RadioPreset | null): void {
		if (this.unplugTimer) clearTimeout(this.unplugTimer);
		this.unplugTimer = null;
		if (!p) {
			if (!this.preset) return;
			this.preset = null;
			this.fade(this.dry.gain, 1);
			this.fade(this.wet.gain, 0);
			this.stopTick();
			// Once silent, take the chain out of the signal path entirely (true bypass, no CPU).
			this.unplugTimer = setTimeout(() => {
				this.unplugTimer = null;
				if (this.preset || !this.wetConnected) return;
				this.input.disconnect(this.norm);
				this.wetConnected = false;
			}, (RAMP_S + 0.05) * 1000);
			return;
		}
		if (!this.wetConnected) {
			this.input.connect(this.norm);
			this.wetConnected = true;
		}
		// Coming from bypass the wet branch is silent: set its values at once, then crossfade.
		// Switching between presets while processing: ramp every parameter.
		const fromBypass = !this.preset;
		this.apply(p, fromBypass ? 0 : RAMP_S);
		this.preset = p;
		this.applyNorm(fromBypass ? 0 : 0.3);
		if (fromBypass) this.resetRider(true);
		this.fade(this.dry.gain, 0);
		this.fade(this.wet.gain, 1);
		if (this.autoTick && !this.tickTimer) this.tickTimer = setInterval(() => this.tick(), RIDER_TICK_MS);
	}

	/** Plex's measured loudness of the song now playing (LUFS), or null when unknown. `newSong`: a new
	 *  song starts (the rider starts over); false = the measurement arrived late for the same song. */
	setLoudness(lufs: number | null, newSong: boolean): void {
		this.loudness = lufs !== null && Number.isFinite(lufs) ? lufs : null;
		if (!this.preset) return;
		this.applyNorm(newSong ? 0.05 : 0.3);
		if (newSong) this.resetRider(true);
	}

	/** After a seek: measure afresh (the gain stays where it is until the rider knows the new spot). */
	seeked(): void {
		if (this.preset) this.resetRider(false);
	}

	private applyNorm(timeConstant: number): void {
		const p = this.preset;
		if (!p) return;
		const lufs = this.loudness ?? ASSUMED_LOUDNESS_DB;
		this.normDb = Math.max(-p.norm.maxCutDb, Math.min(p.norm.maxBoostDb, p.norm.targetDb - lufs));
		const now = this.raw.currentTime;
		this.norm.gain.cancelScheduledValues(now);
		if (timeConstant <= 0) this.norm.gain.value = dbToGain(this.normDb);
		else this.norm.gain.setTargetAtTime(dbToGain(this.normDb), now, timeConstant);
	}

	/** Forget the measured loudness. `toUnity`: also glide the rider back to 0 dB (new song). */
	private resetRider(toUnity: boolean): void {
		this.blocks = [];
		this.heard = 0;
		if (!toUnity) return;
		this.riderDb = 0;
		const now = this.raw.currentTime;
		this.rider.gain.cancelScheduledValues(now);
		this.rider.gain.setTargetAtTime(1, now, 0.05);
	}

	/** One rider step: measure the (normalized) input loudness over the last windowS seconds and
	 *  steer the rider toward the target. */
	tick(): void {
		const p = this.preset;
		if (!p) return;
		this.analyser.getFloatTimeDomainData(this.buf);
		let sum = 0;
		for (let i = 0; i < this.buf.length; i++) sum += this.buf[i] * this.buf[i];
		// The analyser hears the L/R average; +3 dB makes that read like LUFS for typical music.
		const ms = sum / this.buf.length;
		const lufs = (x: number) => -0.691 + 10 * Math.log10(x + 1e-12) + 3.01;
		if (lufs(ms) < RIDER_GATE_DB) return; // silence, a pause, a fade: hold the gain where it is
		const r = p.rider;
		this.blocks.push(ms);
		const keep = Math.max(1, Math.round((r.windowS * 1000) / RIDER_TICK_MS));
		if (this.blocks.length > keep) this.blocks.splice(0, this.blocks.length - keep);
		this.heard++;
		const loud = lufs(this.blocks.reduce((a, b) => a + b, 0) / this.blocks.length);
		let want = Math.max(-r.maxCutDb, Math.min(r.maxBoostDb, p.norm.targetDb - loud));
		// A song's first second (often a quiet intro) may only bring the gain down, never up.
		if (this.heard * RIDER_TICK_MS < RIDER_LEARN_S * 1000) want = Math.min(want, this.riderDb);
		const tc = want < this.riderDb ? r.cutTimeS : r.boostTimeS;
		this.riderDb = want;
		this.rider.gain.setTargetAtTime(dbToGain(want), this.raw.currentTime, tc);
	}

	/** Gain reduction of multiband (busiest band) + limiter right now (dB, ≥ 0). */
	reductionDb(): number {
		if (!this.preset) return 0;
		const r = (n: number) => (Number.isFinite(n) ? -n : 0);
		const b = this.bands;
		const band = Math.max(r(b.low.comp.reduction), r(b.mid.comp.reduction), r(b.high.comp.reduction));
		return Math.max(0, band + r(this.limiter.reduction));
	}

	/** What the rider aims at right now (dB; + = turning up, − = turning down). */
	agcDb(): number {
		return this.preset ? this.riderDb : 0;
	}

	/** Gain before the chain: normalize + rider (dB). */
	inputGainDb(): number {
		return this.preset ? this.normDb + this.riderDb : 0;
	}

	/** The limiter's own gain reduction right now (dB, ≥ 0). */
	limiterDb(): number {
		const r = this.limiter.reduction;
		return this.preset && Number.isFinite(r) ? Math.max(0, -r) : 0;
	}

	/** Highest output sample of the last ~0.17 s (dBFS; -Infinity when silent or off). */
	outputPeakDb(): number {
		if (!this.preset) return -Infinity;
		this.outMeter.getFloatTimeDomainData(this.outBuf);
		let peak = 0;
		for (let i = 0; i < this.outBuf.length; i++) {
			const a = Math.abs(this.outBuf[i]);
			if (a > peak) peak = a;
		}
		return 20 * Math.log10(peak);
	}

	/** LR4 crossover + one compressor and one gain per band, summed into the make-up stage. */
	private buildMultiband(raw: BaseAudioContext): { low: Band; mid: Band; high: Band } {
		const biquad = (type: BiquadFilterType, bank: BiquadFilterNode[]) => {
			const f = raw.createBiquadFilter();
			f.type = type;
			f.Q.value = type === 'allpass' ? BUTTERWORTH_Q_LINEAR : BUTTERWORTH_Q_DB;
			bank.push(f);
			return f;
		};
		// LR4 = two identical Butterworth 2nd-order sections in series.
		const lr4 = (type: 'lowpass' | 'highpass', bank: BiquadFilterNode[]): [BiquadFilterNode, BiquadFilterNode] => {
			const a = biquad(type, bank);
			const b = biquad(type, bank);
			a.connect(b);
			return [a, b];
		};
		const band = (from: AudioNode): Band => {
			const comp = new Compressor();
			const gain = raw.createGain();
			connect(from, comp); // native → Tone node
			comp.connect(gain);
			connect(gain, this.makeup);
			return { comp, gain };
		};
		const [lowIn, lowOut] = lr4('lowpass', this.f1);
		const [restIn, restOut] = lr4('highpass', this.f1);
		const [midIn, midOut] = lr4('lowpass', this.f2);
		const [highIn, highOut] = lr4('highpass', this.f2);
		// LR4 low + high at f2 sums to exactly this allpass: the low band's matching phase turn.
		const ap = biquad('allpass', this.f2);
		this.rider.connect(lowIn);
		this.rider.connect(restIn);
		lowOut.connect(ap);
		restOut.connect(midIn);
		restOut.connect(highIn);
		return { low: band(ap), mid: band(midOut), high: band(highOut) };
	}

	private stopTick() {
		if (this.tickTimer) clearInterval(this.tickTimer);
		this.tickTimer = null;
	}

	private apply(p: RadioPreset, t: number): void {
		const set = (param: RampableParam, value: number) => {
			// Clamp to what the browser accepts (e.g. compressor release ≤ 1 s): a tuning typo in
			// radioPresets.ts must never throw in the middle of playback.
			const v = Math.min(param.maxValue, Math.max(param.minValue, value));
			if (t > 0) param.linearRampTo(v, t);
			else {
				param.cancelScheduledValues(0);
				param.value = v;
			}
		};
		const comp = (c: Compressor, s: CompSettings) => {
			set(c.threshold, s.threshold);
			set(c.ratio, s.ratio);
			set(c.attack, s.attack);
			set(c.release, s.release);
			set(c.knee, s.knee);
		};
		const m = p.multiband;
		const b = this.bands;
		comp(b.low.comp, m.low);
		comp(b.mid.comp, m.mid);
		comp(b.high.comp, m.high);
		const now = this.raw.currentTime;
		const audio = (param: AudioParam, v: number) => {
			param.cancelScheduledValues(now);
			if (t > 0) {
				param.setValueAtTime(param.value, now);
				param.linearRampToValueAtTime(v, now + t);
			} else param.value = v;
		};
		for (const f of this.f1) audio(f.frequency, m.lowFrequency);
		for (const f of this.f2) audio(f.frequency, m.highFrequency);
		// EQ = a gain per band; it also cancels the hidden make-up gain of that band's compressor
		// (otherwise the multiband would tilt the tone).
		audio(b.low.gain.gain, dbToGain(p.eq.lowDb - autoMakeupDb(m.low)));
		audio(b.mid.gain.gain, dbToGain(p.eq.midDb - autoMakeupDb(m.mid)));
		audio(b.high.gain.gain, dbToGain(p.eq.highDb - autoMakeupDb(m.high)));
		set(this.makeup.gain, p.makeupDb);
		set(this.limiter.threshold, p.limiter.ceilingDb);
		set(this.limiterComp.attack, p.limiter.attack);
		set(this.limiterComp.release, p.limiter.release);
		// The limiter adds a little hidden make-up too, which would push peaks above the ceiling.
		set(this.trim.gain, -autoMakeupDb({ threshold: p.limiter.ceilingDb, knee: 0, ratio: 20 }));
		this.setClip(p.clip.kneeDb, p.clip.maxDb);
	}

	/** Soft-clip curve: y = x up to the knee, then a tanh bend that never passes `max`. The curve's
	 *  input range is ±1, and a WaveShaper holds the end values beyond it: max stays the limit. */
	private setClip(kneeDb: number, maxDb: number): void {
		const n = 8192;
		const max = dbToGain(maxDb);
		const knee = Math.min(max * 0.97, dbToGain(kneeDb));
		const curve = new Float32Array(n);
		for (let i = 0; i < n; i++) {
			const x = (i / (n - 1)) * 2 - 1;
			const a = Math.abs(x);
			const y = a <= knee ? a : knee + (max - knee) * Math.tanh((a - knee) / (max - knee));
			curve[i] = Math.sign(x) * y;
		}
		this.clip.curve = curve;
	}

	private fade(g: AudioParam, to: number): void {
		const now = this.raw.currentTime;
		g.cancelScheduledValues(now);
		g.setValueAtTime(g.value, now);
		g.linearRampToValueAtTime(to, now + RAMP_S);
	}
}
