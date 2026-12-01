<script lang="ts">
	// Settings → Artiestbeelden ophalen (Studio): the overnight bulk run, with progress.
	import { extSync, extFill, startExtSync, stopExtSync, resetExtSync, startExtFill, stopExtFill } from './extSync.svelte';
	import { fmtDate } from './format';

	const pct = $derived(extSync.total ? Math.min(100, (extSync.done / extSync.total) * 100) : 0);
	const eta = $derived.by(() => {
		if (!extSync.running || !extSync.msPerItem || !extSync.total) return '';
		const mins = Math.round(((extSync.total - extSync.done) * extSync.msPerItem) / 60000);
		return mins >= 60 ? `nog ±${Math.floor(mins / 60)} u ${mins % 60} min` : `nog ±${mins} min`;
	});
	const n = (v: number) => v.toLocaleString('nl-NL');
	const fillPct = $derived(extFill.total ? Math.min(100, (extFill.done / extFill.total) * 100) : 0);
</script>

<div class="group" id="artiestbeelden">
	<h2>Artiestbeelden ophalen</h2>
	<p class="dim">
		Haalt voor alle artiesten in je bibliotheken foto's, bio's en echte namen op (TheAudioDB, Deezer, Discogs) en bewaart ze, zodat
		artiestpagina's meteen compleet zijn. Duurt een nacht: laat dit tabblad openstaan en de Mac aan het
		stroomnet. Je kunt het tussendoor stoppen; hij gaat later verder waar hij was.
	</p>

	{#if extSync.total || extSync.running}
		<div class="bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pct)}>
			<span style="width: {pct}%"></span>
		</div>
		<p class="stat">
			<strong>{n(extSync.done)}</strong> van {n(extSync.total || 0)} artiesten
			{#if eta}· {eta}{/if}
		</p>
		<p class="stat dim">
			Brede foto: {n(extSync.wide)} · Foto: {n(extSync.photo)} · Bio: {n(extSync.bio)} · Opgeslagen: {n(extSync.stored)}
		</p>
		{#if extSync.running && (extSync.waiting || extSync.current)}
			<p class="stat dim now">{extSync.waiting || extSync.current}</p>
		{/if}
		{#if extSync.finishedAt}
			<p class="stat dim">Klaar op {fmtDate(Math.round(extSync.finishedAt / 1000))}.</p>
		{/if}
	{/if}
	{#if extSync.error}<p class="err">{extSync.error}</p>{/if}

	<div class="row">
		{#if extSync.running}
			<button class="pill" onclick={stopExtSync}>Stoppen</button>
		{:else if !extFill.running}
			<button class="pill fill" onclick={startExtSync}>
				{extSync.done && !extSync.finishedAt ? 'Verder gaan' : extSync.finishedAt ? 'Opnieuw ophalen' : 'Start'}
			</button>
			{#if extSync.done && !extSync.finishedAt}
				<button class="pill" onclick={resetExtSync}>Opnieuw beginnen</button>
			{/if}
		{/if}
	</div>

	<h3>Aanvulronde: brede foto's</h3>
	<p class="dim">
		Vraagt fanart.tv opnieuw naar brede foto's, alleen voor opgeslagen artiesten die er nog geen hebben. Duurt
		minuten, niet een nacht, en werkt gewoon vanaf de live site.
	</p>
	{#if extFill.running || extFill.total}
		<div class="bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(fillPct)}>
			<span style="width: {fillPct}%"></span>
		</div>
		<p class="stat">
			<strong>{n(extFill.done)}</strong> van {n(extFill.total)} artiesten · nieuwe brede foto's: {n(extFill.found)} · opgeslagen: {n(extFill.stored)}
		</p>
		{#if extFill.running && extFill.current}<p class="stat dim now">{extFill.current}</p>{/if}
		{#if extFill.finishedAt}<p class="stat dim">Klaar op {fmtDate(Math.round(extFill.finishedAt / 1000))}.</p>{/if}
	{/if}
	{#if extFill.error}<p class="err">{extFill.error}</p>{/if}
	<div class="row">
		{#if extFill.running}
			<button class="pill" onclick={stopExtFill}>Stoppen</button>
		{:else if !extSync.running}
			<button class="pill" onclick={startExtFill}>Aanvulronde starten</button>
		{/if}
	</div>
</div>

<style>
	h3 {
		margin: 26px 0 4px;
		font-size: 16px;
	}
	.bar {
		height: 6px;
		border-radius: 999px;
		background: var(--st-border-2);
		overflow: hidden;
		margin: 14px 0 10px;
	}
	.bar span {
		display: block;
		height: 100%;
		background: var(--accent);
		transition: width 0.3s;
	}
	.stat {
		margin: 2px 0;
		font-size: 14px;
	}
	.now {
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.err {
		color: #ff8a80;
		font-size: 14px;
	}
	.row {
		display: flex;
		gap: 8px;
		margin-top: 14px;
	}
	.pill {
		min-height: 44px;
		padding: 0 20px;
		border-radius: 999px;
		border: 1px solid var(--st-border-3);
		color: var(--st-text);
		font-weight: 600;
		font-size: 14px;
	}
	.pill:hover {
		background: var(--st-surface-2);
	}
	.pill.fill {
		background: var(--accent);
		border-color: var(--accent);
		color: var(--st-on-accent);
	}
</style>
