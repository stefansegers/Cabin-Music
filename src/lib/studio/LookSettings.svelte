<script lang="ts">
	// Settings → Uiterlijk: Automatisch / Tesla / Studio. Shown in both looks (so you can always
	// switch back), styled with fallbacks to the Tesla tokens.
	import { look, setLook, autoLook, type LookChoice } from '$lib/stores/look.svelte';

	const cards: { id: LookChoice; title: string; text: string }[] = [
		{ id: 'auto', title: 'Automatisch', text: 'Tesla in de auto en op touchscreens, Studio op een computer met muis.' },
		{ id: 'tesla', title: 'Tesla', text: 'Grote knoppen, gemaakt voor het scherm in de auto.' },
		{ id: 'studio', title: 'Studio', text: 'Rijkere weergave voor desktop: artiestfoto, bio, discografie.' }
	];
	const name = (l: string) => (l === 'studio' ? 'Studio' : 'Tesla');
	const activeText = $derived(
		look.override
			? `${name(look.resolved)} (tijdelijk via ?look= in de adresbalk)`
			: look.choice === 'auto'
				? `${name(autoLook())} (automatisch)`
				: name(look.resolved)
	);
</script>

<div class="group look">
	<h2>Uiterlijk</h2>
	<div class="cards" role="radiogroup" aria-label="Uiterlijk">
		{#each cards as c (c.id)}
			<button
				class="card"
				class:on={look.choice === c.id}
				role="radio"
				aria-checked={look.choice === c.id}
				onclick={() => setLook(c.id)}
			>
				<span class="t">{c.title}</span>
				<span class="d">{c.text}</span>
			</button>
		{/each}
	</div>
	<p class="now">Nu actief: <strong>{activeText}</strong></p>
</div>

<style>
	.cards {
		display: grid;
		grid-template-columns: repeat(3, minmax(0, 1fr));
		gap: 12px;
	}
	.card {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: 6px;
		min-height: 44px;
		padding: 16px 18px;
		text-align: left;
		border-radius: 12px;
		background: var(--st-surface, var(--surface));
		border: 2px solid var(--st-border-2, var(--border));
	}
	.card:hover {
		border-color: var(--st-border-3, var(--text-dim));
	}
	.card.on {
		border-color: var(--accent);
	}
	.t {
		font-weight: 700;
		font-size: 1.05em;
		font-family: var(--st-font-head, inherit);
	}
	.d {
		color: var(--st-text-2, var(--text-dim));
		font-size: 0.85em;
		line-height: 1.4;
	}
	.now {
		margin: 12px 0 0;
		color: var(--st-text-2, var(--text-dim));
	}
	.now strong {
		color: var(--st-text, var(--text));
	}
	@media (max-width: 699px) {
		.cards {
			grid-template-columns: minmax(0, 1fr);
		}
	}
</style>
