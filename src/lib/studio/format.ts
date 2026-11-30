// Small formatting helpers for the Studio look (Dutch).

/** Seconds → m:ss (or h:mm:ss). */
export function fmtTime(s: number | null | undefined): string {
	if (!s || !Number.isFinite(s) || s < 0) return '0:00';
	const t = Math.floor(s);
	const h = Math.floor(t / 3600);
	const m = Math.floor((t % 3600) / 60);
	const sec = String(t % 60).padStart(2, '0');
	return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
}

/** Plex duration (ms) → m:ss. */
export const fmtMs = (ms: number | null | undefined): string => fmtTime((ms ?? 0) / 1000);

/** Unix seconds → "12 nov 2026". */
export function fmtDate(unix: number | null | undefined): string {
	if (!unix) return '';
	return new Date(unix * 1000).toLocaleDateString('nl-NL', { day: 'numeric', month: 'short', year: 'numeric' });
}

/** "1 album" / "3 albums". */
export function plural(n: number, one: string, many: string): string {
	return `${n.toLocaleString('nl-NL')} ${n === 1 ? one : many}`;
}
