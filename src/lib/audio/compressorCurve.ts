// The hidden make-up gain of a Web Audio DynamicsCompressorNode.
//
// Chromium (and the Web Audio spec) boosts every compressor's output by a fixed "make-up gain"
// derived from its static curve: makeup = (1 / curve(0 dBFS)) ^ 0.6. With a few compressors in a row
// that adds up to many dB, which would make "Radio" far louder than "Off" for reasons nobody chose.
// This is a port of Chromium's DynamicsCompressorKernel static-curve maths, so the chain can cancel
// that gain exactly and the preset numbers mean what they say.

const db = (lin: number) => (lin > 0 ? 20 * Math.log10(lin) : -1000);
const lin = (d: number) => Math.pow(10, d / 20);

type Curve = { linT: number; k: number; slope: number; kneeThresholdLin: number; kneeThresholdDb: number; yKneeDb: number };

/** Exponential knee: linear below the threshold, then curving toward the ratio's slope. */
function kneeCurve(x: number, k: number, linT: number): number {
	if (x < linT) return x;
	return linT + (1 - Math.exp(-k * (x - linT))) / k;
}

/** dB slope of the knee curve at x (1 = no compression). */
function slopeAt(x: number, k: number, linT: number): number {
	if (x < linT) return 1;
	const x2 = x * 1.001;
	const xDb = db(x);
	const x2Db = db(x2);
	return (db(kneeCurve(x2, k, linT)) - db(kneeCurve(x, k, linT))) / (x2Db - xDb);
}

/** The knee steepness k for which the curve reaches `slope` at the knee's end (Chromium: KAtSlope). */
function kAtSlope(slope: number, thresholdDb: number, kneeDb: number, linT: number): number {
	const x = lin(thresholdDb + kneeDb);
	let minK = 0.1;
	let maxK = 10000;
	let k = 5;
	for (let i = 0; i < 15; i++) {
		if (slopeAt(x, k, linT) < slope) maxK = k;
		else minK = k;
		k = Math.sqrt(minK * maxK);
	}
	return k;
}

function curve(thresholdDb: number, kneeDb: number, ratio: number): Curve {
	const linT = lin(thresholdDb);
	const slope = 1 / ratio;
	const k = kAtSlope(slope, thresholdDb, kneeDb, linT);
	const kneeThresholdDb = thresholdDb + kneeDb;
	const kneeThresholdLin = lin(kneeThresholdDb);
	return { linT, k, slope, kneeThresholdLin, kneeThresholdDb, yKneeDb: db(kneeCurve(kneeThresholdLin, k, linT)) };
}

function saturate(x: number, c: Curve): number {
	if (x < c.kneeThresholdLin) return kneeCurve(x, c.k, c.linT);
	return lin(c.yKneeDb + c.slope * (db(x) - c.kneeThresholdDb));
}

/** The make-up gain (dB, ≥ 0) the browser adds to a compressor with these settings. */
export function autoMakeupDb(c: { threshold: number; knee: number; ratio: number }): number {
	if (c.ratio <= 1) return 0;
	const fullRangeGain = saturate(1, curve(c.threshold, c.knee, c.ratio));
	return 0.6 * -db(fullRangeGain);
}
