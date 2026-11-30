// Radio-modus effect chain (Tone.js). Loaded on demand (dynamic import) the first time Radio-modus
// is used, so Tone.js never costs anything when the mode stays off.
//
//            ┌──────────────────── dry (true bypass) ─────────────────────┐
//   input ───┤                                                             ├──► output
//            └─ agc rider → multiband (+ eq per band) → makeup → limiter → trim → safety clip ── wet
//                  ▲
//   input → K-weighting → analyser (side chain: measures loudness for the rider, not in the signal)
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
import { AGC_GATE_DB, AGC_TICK_MS, LIMITER, RAMP_S, type CompSettings, type RadioPreset } from './radioPresets';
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
	private preset: RadioPreset | null = null;
	private wetConnected = false;
	private unplugTimer: ReturnType<typeof setTimeout> | null = null;
	private tickTimer: ReturnType<typeof setInterval> | null = null;
	private power = 0; // smoothed loudness (mean square); 0 = nothing measured yet
	private riderDb = 0;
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

		// AGC: the rider gain, and the K-weighted (BS.1770) loudness side chain that steers it.
		this.rider = raw.createGain();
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

		this.makeup = new Gain(0, 'decibels');
		this.bands = this.buildMultiband(raw); // feeds this.makeup, so it comes after it
		this.limiter = new Limiter(-1);
		// Tone.Limiter is a Compressor with Tone's default 30 dB soft knee, which makes it a gentle
		// compressor rather than a ceiling. Its input IS that compressor: make the knee hard.
		this.limiterComp = this.limiter.input as unknown as Compressor;
		this.limiterComp.knee.value = 0;
		this.limiterComp.attack.value = LIMITER.attack;
		this.limiterComp.release.value = LIMITER.release;
		this.trim = new Gain(0, 'decibels');
		// Safety net after the limiter. A Web Audio "limiter" is a 20:1 compressor, so a hard-driven
		// transient still overshoots its ceiling (measured: up to +0.45 dBFS). This curve is exactly
		// linear up to the ceiling and only rounds off what gets past it, never above -0.2 dBFS.
		this.clip = raw.createWaveShaper();
		// No oversampling: its interpolation filter rings and itself pushed peaks back over 0 dBFS
		// (measured +0.19). It only ever touches rare overshoots, so aliasing is not an issue.
		this.clip.oversample = 'none';
		this.setCeiling(-1);

		this.makeup.chain(this.limiter, this.trim);
		this.trim.connect(this.clip);
		this.clip.connect(this.wet);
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
				this.input.disconnect(this.rider);
				this.input.disconnect(this.sideIn);
				this.wetConnected = false;
			}, (RAMP_S + 0.05) * 1000);
			return;
		}
		if (!this.wetConnected) {
			this.input.connect(this.rider);
			this.input.connect(this.sideIn);
			this.wetConnected = true;
		}
		// Coming from bypass the wet branch is silent: set its values at once, then crossfade.
		// Switching between presets while processing: ramp every parameter.
		this.apply(p, this.preset ? RAMP_S : 0);
		this.preset = p;
		this.fade(this.dry.gain, 0);
		this.fade(this.wet.gain, 1);
		if (this.autoTick && !this.tickTimer) this.tickTimer = setInterval(() => this.tick(), AGC_TICK_MS);
	}

	/** One AGC step: measure the input loudness, steer the rider toward the target. */
	tick(): void {
		const p = this.preset;
		if (!p) return;
		this.analyser.getFloatTimeDomainData(this.buf);
		let sum = 0;
		for (let i = 0; i < this.buf.length; i++) sum += this.buf[i] * this.buf[i];
		// The analyser hears the L/R average; +3 dB makes that read like LUFS for typical music.
		const ms = sum / this.buf.length;
		const blockDb = -0.691 + 10 * Math.log10(ms + 1e-12) + 3.01;
		if (blockDb < AGC_GATE_DB) return; // silence, a pause, a fade: hold the gain where it is
		const dt = AGC_TICK_MS / 1000;
		this.power = this.power === 0 ? ms : this.power + (ms - this.power) * Math.min(1, dt / p.agc.timeS);
		const loud = -0.691 + 10 * Math.log10(this.power) + 3.01;
		const want = Math.max(-p.agc.maxCutDb, Math.min(p.agc.maxBoostDb, p.agc.targetDb - loud));
		this.riderDb = want;
		// Glide between steps (no zipper noise); the slowness itself comes from the smoothing above.
		this.rider.gain.setTargetAtTime(dbToGain(want), this.raw.currentTime, 0.25);
	}

	/** Gain reduction of multiband (busiest band) + limiter right now (dB, ≥ 0). */
	reductionDb(): number {
		if (!this.preset) return 0;
		const r = (n: number) => (Number.isFinite(n) ? -n : 0);
		const b = this.bands;
		const band = Math.max(r(b.low.comp.reduction), r(b.mid.comp.reduction), r(b.high.comp.reduction));
		return Math.max(0, band + r(this.limiter.reduction));
	}

	/** What the AGC rider does right now (dB; + = turning up, − = turning down). */
	agcDb(): number {
		return this.preset ? this.riderDb : 0;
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
		set(this.limiter.threshold, p.ceilingDb);
		// The limiter adds a little hidden make-up too, which would push peaks above the ceiling.
		set(this.trim.gain, -autoMakeupDb({ threshold: p.ceilingDb, knee: 0, ratio: 20 }));
		this.setCeiling(p.ceilingDb);
	}

	/** Soft-clip curve: y = x up to the ceiling, then a tanh bend that never passes `max`. */
	private setCeiling(ceilingDb: number): void {
		const n = 8192;
		const knee = Math.min(0.97, dbToGain(ceilingDb));
		const max = dbToGain(-0.2);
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
