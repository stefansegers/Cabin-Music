<script lang="ts">
	import { page } from '$app/state';
	import Icon from '$lib/components/Icon.svelte';
	import { extSync } from './extSync.svelte';

	const syncPct = $derived(extSync.total ? Math.floor((extSync.done / extSync.total) * 100) : 0);

	const items = [
		{ href: '/', label: 'Home', icon: 'home' },
		{ href: '/search', label: 'Zoeken', icon: 'search' },
		{ href: '/artists', label: 'Artiesten', icon: 'artist' },
		{ href: '/albums', label: 'Albums', icon: 'album' },
		{ href: '/tracks', label: 'Nummers', icon: 'track' },
		{ href: '/mixes', label: 'Mixes', icon: 'queue' },
		{ href: '/playlists', label: 'Afspeellijsten', icon: 'playlist' },
		{ href: '/radio', label: 'Radio', icon: 'radio' }
	];
	const more = [
		{ href: '/genres', label: 'Genres', icon: 'genre' },
		{ href: '/folders', label: 'Mappen', icon: 'folder' }
	];

	function active(href: string): boolean {
		const p = page.url.pathname;
		if (href === '/') return p === '/';
		// Artist and album pages belong under their lists.
		if (href === '/artists' && p.startsWith('/artist/')) return true;
		if (href === '/albums' && p.startsWith('/album/')) return true;
		if (href === '/playlists' && p.startsWith('/playlist/')) return true;
		if (href === '/radio' && (p.startsWith('/decade') || p.startsWith('/dailymix'))) return true;
		return p.startsWith(href);
	}
</script>

<nav class="side" aria-label="Hoofdmenu">
	<a class="logo" href="/">Teslaplex<span>.</span></a>
	<ul class="nav">
		{#each items as it (it.href)}
			<li>
				<a href={it.href} class:on={active(it.href)} aria-current={active(it.href) ? 'page' : undefined}>
					<Icon name={it.icon} size={20} /><span>{it.label}</span>
				</a>
			</li>
		{/each}
	</ul>
	<ul class="nav sub">
		{#each more as it (it.href)}
			<li>
				<a href={it.href} class:on={active(it.href)} aria-current={active(it.href) ? 'page' : undefined}>
					<Icon name={it.icon} size={20} /><span>{it.label}</span>
				</a>
			</li>
		{/each}
	</ul>
	<ul class="nav bottom">
		{#if extSync.running}
			<li>
				<!-- The overnight artist-image run is busy (Settings → Artiestbeelden ophalen). -->
				<a class="sync" href="/settings#artiestbeelden" title={extSync.waiting || extSync.current}>
					<span class="lamp" aria-hidden="true"></span>
					<span>Beelden ophalen · {syncPct}%</span>
				</a>
			</li>
		{/if}
		<li>
			<a href="/settings" class:on={active('/settings')} aria-current={active('/settings') ? 'page' : undefined}>
				<Icon name="settings" size={20} /><span>Instellingen</span>
			</a>
		</li>
	</ul>
</nav>

<style>
	.side {
		grid-column: 1;
		grid-row: 1;
		display: flex;
		flex-direction: column;
		gap: 4px;
		padding: 28px 16px 20px;
		background: var(--st-bg);
		border-right: 1px solid var(--st-border-1);
		overflow-y: auto;
	}
	.logo {
		font-family: var(--st-font-head);
		font-weight: 700;
		font-size: 26px;
		letter-spacing: -0.03em;
		color: var(--st-text);
		text-decoration: none;
		padding: 0 12px 24px;
	}
	.logo span {
		color: var(--accent);
	}
	.nav {
		list-style: none;
		margin: 0;
		padding: 0;
		display: flex;
		flex-direction: column;
		gap: 2px;
	}
	.sub {
		margin-top: 12px;
		padding-top: 12px;
		border-top: 1px solid var(--st-border-1);
	}
	.bottom {
		margin-top: auto;
		padding-top: 16px;
	}
	.nav a {
		display: flex;
		align-items: center;
		gap: 14px;
		min-height: 44px;
		padding: 0 12px;
		border-radius: 10px;
		color: var(--st-text-2);
		text-decoration: none;
		font-weight: 500;
		font-size: 15px;
		transition: background 0.15s, color 0.15s;
	}
	.nav a:hover {
		background: var(--st-surface);
		color: var(--st-text);
	}
	.nav a.on {
		background: var(--st-surface-2);
		color: var(--st-text);
		box-shadow: inset 3px 0 0 var(--accent);
	}
	.nav a.on :global(svg) {
		color: var(--accent);
	}

	.nav a.sync {
		font-size: 13px;
		color: var(--st-text-2);
		gap: 12px;
	}
	.lamp {
		flex: 0 0 auto;
		width: 8px;
		height: 8px;
		margin: 0 6px;
		border-radius: 50%;
		background: var(--accent);
		box-shadow: 0 0 0 0 var(--accent);
		animation: pulse 1.8s ease-out infinite;
	}
	@keyframes pulse {
		0% {
			box-shadow: 0 0 0 0 color-mix(in srgb, var(--accent) 60%, transparent);
		}
		100% {
			box-shadow: 0 0 0 8px transparent;
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.lamp {
			animation: none;
		}
	}

	/* Narrow: the sidebar becomes a bar above the content. */
	@media (max-width: 899px) {
		.side {
			grid-column: 1;
			grid-row: 1;
			flex-direction: row;
			align-items: center;
			gap: 8px;
			padding: 10px 12px;
			border-right: 0;
			border-bottom: 1px solid var(--st-border-1);
			overflow-x: auto;
			overflow-y: hidden;
			scrollbar-width: none;
		}
		.logo {
			padding: 0 10px 0 4px;
			font-size: 22px;
			flex: 0 0 auto;
		}
		.nav {
			flex-direction: row;
		}
		.sub,
		.bottom {
			margin: 0;
			padding: 0 0 0 8px;
			border-top: 0;
			border-left: 1px solid var(--st-border-1);
		}
		.nav a {
			white-space: nowrap;
			gap: 8px;
		}
		.nav a.on {
			box-shadow: inset 0 -2px 0 var(--accent);
		}
	}
</style>
