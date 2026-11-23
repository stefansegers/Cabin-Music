// Which extra columns track lists show: BPM, key, length, love. Per device (the car's wide screen
// has room for all of them, a phone doesn't), so it lives in localStorage, not the synced KV.
// Persisted to cabin.columns.

import { readJSON, writeJSON } from '$lib/plex/storage';
import { STORAGE_PREFIX } from '$lib/plex/config';

export type Column = 'bpm' | 'key' | 'dur' | 'love';
export type Columns = Record<Column, boolean>;

export const COLUMNS: { id: Column; label: string }[] = [
	{ id: 'bpm', label: 'BPM' },
	{ id: 'key', label: 'Key' },
	{ id: 'dur', label: 'Length' },
	{ id: 'love', label: 'Love' }
];

const KEY = STORAGE_PREFIX + 'columns';

// Phones (shortest screen side < 700 css px, same test as the display size) start with just the
// key, so the title and artist stay readable. Everything else starts with all columns.
function defaults(): Columns {
	const phone = typeof screen !== 'undefined' && Math.min(screen.width, screen.height) < 700;
	return phone
		? { bpm: false, key: true, dur: false, love: false }
		: { bpm: true, key: true, dur: true, love: true };
}

export const columns: Columns = $state({ ...defaults(), ...readJSON<Partial<Columns>>(KEY, {}) });

export function toggleColumn(id: Column): void {
	columns[id] = !columns[id];
	writeJSON(KEY, { ...columns });
}
