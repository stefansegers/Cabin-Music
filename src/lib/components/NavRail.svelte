<script lang="ts">
	import { page } from '$app/state';
	import Icon from './Icon.svelte';

	// `tab`: also a tab in the phone's bottom bar. The others live behind "More" there.
	const items = [
		{ href: '/', label: 'Home', icon: 'home', tab: true },
		{ href: '/artists', label: 'Artists', icon: 'artist', tab: false },
		{ href: '/albums', label: 'Albums', icon: 'album', tab: false },
		{ href: '/tracks', label: 'Tracks', icon: 'track', tab: false },
		{ href: '/playlists', label: 'Playlists', icon: 'playlist', tab: true },
		{ href: '/folders', label: 'Folders', icon: 'folder', tab: true },
		{ href: '/genres', label: 'Genres', icon: 'genre', tab: true },
		{ href: '/search', label: 'Search', icon: 'search', tab: true },
		{ href: '/settings', label: 'Settings', icon: 'settings', tab: false }
	];
	const extra = items.filter((it) => !it.tab);

	let moreOpen = $state(false);

	function isActive(href: string): boolean {
		const p = page.url.pathname;
		return href === '/' ? p === '/' : p.startsWith(href);
	}
	const moreActive = $derived(extra.some((it) => isActive(it.href)));
</script>

<nav class="rail" aria-label="Primary">
	{#each items as it (it.href)}
		<a
			class="item"
			class:extra={!it.tab}
			class:active={isActive(it.href)}
			href={it.href}
			aria-current={isActive(it.href) ? 'page' : undefined}
		>
			<Icon name={it.icon} />
			<span class="lbl">{it.label}</span>
		</a>
	{/each}
	<button
		class="item more"
		class:active={moreActive || moreOpen}
		onclick={() => (moreOpen = !moreOpen)}
		aria-expanded={moreOpen}
	>
		<Icon name="more" />
		<span class="lbl">More</span>
	</button>
</nav>

{#if moreOpen}
	<button class="scrim" aria-label="Close menu" onclick={() => (moreOpen = false)}></button>
	<div class="sheet" role="menu">
		{#each extra as it (it.href)}
			<a
				class="row"
				class:active={isActive(it.href)}
				href={it.href}
				role="menuitem"
				onclick={() => (moreOpen = false)}
			>
				<Icon name={it.icon} />
				<span>{it.label}</span>
			</a>
		{/each}
	</div>
{/if}

<style>
	.rail {
		flex: 0 0 auto;
		width: clamp(6rem, 11vw, 9.375rem);
		height: 100%;
		display: flex;
		flex-direction: column;
		gap: 0.25rem;
		padding: 1rem 0.5rem;
		padding-left: max(0.5rem, env(safe-area-inset-left));
		background: var(--bg-elevated);
		overflow-y: auto;
	}
	:global([data-drive='rhd']) .rail {
		padding-left: 0.5rem;
		padding-right: max(0.5rem, env(safe-area-inset-right));
	}
	.item {
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: 0.35rem;
		min-height: var(--tap-min);
		padding: 0.5rem;
		border-radius: 0.875rem;
		color: var(--text-dim);
		text-decoration: none;
		text-align: center;
	}
	.item.active {
		color: var(--accent);
		background: var(--surface);
	}
	.lbl {
		font-size: 0.8rem;
		font-weight: 600;
		letter-spacing: 0.01em;
	}
	.more,
	.scrim,
	.sheet {
		display: none;
	}

	/* Phone (portrait): the rail becomes a bottom tab bar, under the mini player. */
	@media (max-width: 699px) {
		.rail {
			order: 3;
			width: auto;
			height: auto;
			flex-direction: row;
			gap: 0;
			padding: 0.25rem max(0.25rem, env(safe-area-inset-right))
				max(0.25rem, env(safe-area-inset-bottom)) max(0.25rem, env(safe-area-inset-left));
			border-top: 1px solid var(--border);
			overflow: visible;
		}
		:global([data-drive='rhd']) .rail {
			padding-left: max(0.25rem, env(safe-area-inset-left));
		}
		.item {
			flex: 1 1 0;
			min-width: 0;
			min-height: 3.25rem;
			gap: 0.15rem;
			padding: 0.35rem 0;
			border-radius: 0.75rem;
		}
		.item.active {
			background: none;
		}
		.item.extra {
			display: none;
		}
		/* Tab order: Home, Genres, Folders, Playlists, Search, More. */
		.item[href='/genres'] {
			order: 1;
		}
		.item[href='/folders'] {
			order: 2;
		}
		.item[href='/playlists'] {
			order: 3;
		}
		.item[href='/search'] {
			order: 4;
		}
		.more {
			order: 5;
		}
		.more {
			display: flex;
		}
		.lbl {
			font-size: 0.66rem;
			white-space: nowrap;
		}
		.scrim {
			display: block;
			position: fixed;
			inset: 0;
			z-index: 150;
			background: rgba(0, 0, 0, 0.35);
		}
		.sheet {
			display: flex;
			flex-direction: column;
			position: fixed;
			z-index: 151;
			right: 0.75rem;
			bottom: calc(4.5rem + env(safe-area-inset-bottom));
			min-width: 13rem;
			padding: 0.4rem;
			border-radius: 1rem;
			background: var(--bg-elevated);
			border: 1px solid var(--border);
			box-shadow: 0 0.75rem 2rem var(--shadow);
		}
		.row {
			display: flex;
			align-items: center;
			gap: 0.85rem;
			min-height: 3.25rem;
			padding: 0 1rem;
			border-radius: 0.7rem;
			color: var(--text);
			text-decoration: none;
			font-weight: 600;
		}
		.row.active {
			color: var(--accent);
			background: var(--surface);
		}
	}
</style>
