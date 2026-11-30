<script lang="ts">
	// Radio-modus meter for Settings: output peak with a clip lamp, limiter and total compression, and
	// the gain in front of the chain (normalize + rider). Polled at ~12 fps and only while the mode is
	// processing: large, calm numbers for the car screen, little CPU.
	import { radio, radioMeter, type RadioMeter } from '$lib/stores/radio.svelte';

	let { nl = false }: { nl?: boolean } = $props();

	const POLL_MS = 80; // ~12 fps
	const CLIP_DB = -0.5; // the lamp lights above this output peak…
	const CLIP_HOLD_MS = 2000; // …and stays on this long
	const FLOOR_DB = -30; // left end of the peak bar
	const HOLD_DECAY_DB = 0.6; // peak-hold mark falls this much per poll

	const idle: RadioMeter = { reduction: 0, limiter: 0, agc: 0, input: 0, peak: -Infinity };
	let m = $state(idle);
	let hold = $state(-Infinity);
	let clipUntil = $state(0);
	let now = $state(0);

	$effect(() => {
		if (radio.status !== 'active') {
			m = idle;
			hold = -Infinity;
			return;
		}
		const id = setInterval(() => {
			m = radioMeter();
			now = Date.now();
			hold = Math.max(m.peak, hold - HOLD_DECAY_DB);
			if (m.peak > CLIP_DB) clipUntil = now + CLIP_HOLD_MS;
		}, POLL_MS);
		return () => clearInterval(id);
	});

	const pct = (db: number) => (Number.isFinite(db) ? Math.max(0, Math.min(100, ((db - FLOOR_DB) / -FLOOR_DB) * 100)) : 0);
	const fmt = (db: number) => (Number.isFinite(db) ? db.toFixed(1) : '–∞');
	const signed = (db: number) => (db >= 0.05 ? '+' : '') + db.toFixed(1);
	const clipping = $derived(clipUntil > now);
	const L = $derived(
		nl
			? { peak: 'Uitgang', clip: 'Clip', lim: 'Limiter', comp: 'Compressie', input: 'Ingangsgain' }
			: { peak: 'Output', clip: 'Clip', lim: 'Limiter', comp: 'Compression', input: 'Input gain' }
	);
</script>

{#if radio.status === 'active'}
	<div class="rm">
		<div class="row">
			<span class="lbl">{L.peak}</span>
			<span class="bar" aria-hidden="true">
				<span class="fill" class:hot={m.peak > -3} style="width: {pct(m.peak)}%"></span>
				<span class="hold" style="left: {pct(hold)}%"></span>
			</span>
			<span class="val">{fmt(m.peak)} dB</span>
			<span class="lamp" class:on={clipping} role="status" aria-label={clipping ? L.clip : ''}>{L.clip}</span>
		</div>
		<div class="nums">
			<span><span class="lbl">{L.lim}</span> <b>{m.limiter.toFixed(1)}</b> dB</span>
			<span><span class="lbl">{L.comp}</span> <b>{m.reduction.toFixed(1)}</b> dB</span>
			<span><span class="lbl">{L.input}</span> <b>{signed(m.input)}</b> dB</span>
		</div>
	</div>
{/if}

<style>
	.rm {
		margin-top: 1rem;
		display: grid;
		gap: 0.8rem;
		font-variant-numeric: tabular-nums;
	}
	.row {
		display: flex;
		align-items: center;
		gap: 0.9rem;
	}
	.lbl {
		color: var(--st-text-2, var(--text-dim));
	}
	.bar {
		position: relative;
		flex: 1;
		max-width: 22rem;
		height: 0.7rem;
		border-radius: 999px;
		background: var(--st-surface-2, var(--surface));
		overflow: hidden;
	}
	.fill {
		position: absolute;
		inset: 0 auto 0 0;
		background: var(--accent);
	}
	.fill.hot {
		background: #e0a030;
	}
	.hold {
		position: absolute;
		top: 0;
		bottom: 0;
		width: 2px;
		margin-left: -1px;
		background: var(--st-text, var(--text));
	}
	.val {
		min-width: 5rem;
		text-align: right;
	}
	.lamp {
		padding: 0.15rem 0.6rem;
		border-radius: 0.4rem;
		font-size: 0.8em;
		font-weight: 700;
		letter-spacing: 0.04em;
		text-transform: uppercase;
		color: var(--st-text-2, var(--text-dim));
		border: 1px solid var(--st-border-3, var(--border, currentColor));
		opacity: 0.5;
	}
	.lamp.on {
		color: #fff;
		background: #d42a2a;
		border-color: #d42a2a;
		opacity: 1;
	}
	.nums {
		display: flex;
		flex-wrap: wrap;
		gap: 0.6rem 1.6rem;
	}
	.nums b {
		font-weight: 600;
	}
</style>
