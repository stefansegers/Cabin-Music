// Which language is a bio in? Only Dutch and English are shown: Plex and TheAudioDB both hand out
// French (or German, Spanish…) text for some artists, even in TheAudioDB's "English" field
// (e.g. Roméo: Plex's summary and strBiographyEN are the same French text).
//
// A tiny stop-word vote is enough for paragraphs of prose: count the most common function words of
// each language and take the winner. Too few hits (a one-line bio, a list of names) = can't tell =
// allowed, so nothing is hidden on a guess.

const WORDS: Record<string, string[]> = {
	nl: ['de', 'het', 'een', 'en', 'van', 'is', 'in', 'op', 'met', 'die', 'dat', 'voor', 'zijn', 'werd', 'ook', 'als', 'bij', 'naar', 'uit', 'door', 'hij', 'zij', 'niet', 'nog', 'wordt', 'heeft', 'haar', 'over', 'deze', 'maar'],
	en: ['the', 'and', 'of', 'to', 'in', 'is', 'was', 'his', 'her', 'with', 'for', 'as', 'on', 'by', 'he', 'she', 'that', 'from', 'their', 'were', 'which', 'has', 'have', 'at', 'it', 'they', 'an', 'who', 'this', 'also'],
	fr: ['le', 'la', 'les', 'des', 'du', 'et', 'est', 'un', 'une', 'dans', 'pour', 'qui', 'que', 'sur', 'avec', 'au', 'aux', 'il', 'elle', 'son', 'sa', 'ses', 'pas', 'ne', 'en', 'par', 'plus', 'ce', 'cette', 'après'],
	de: ['der', 'die', 'das', 'und', 'ist', 'ein', 'eine', 'mit', 'von', 'den', 'dem', 'im', 'zu', 'auf', 'für', 'sich', 'nicht', 'auch', 'wurde', 'sie', 'er', 'des', 'als', 'bei', 'nach', 'aus', 'seine', 'wird', 'über', 'durch'],
	es: ['el', 'los', 'las', 'del', 'y', 'es', 'una', 'con', 'por', 'para', 'que', 'su', 'sus', 'se', 'como', 'fue', 'más', 'pero', 'al', 'lo'],
	it: ['il', 'gli', 'della', 'di', 'che', 'è', 'per', 'con', 'una', 'sono', 'nel', 'alla', 'dei', 'delle', 'anche', 'come', 'suo', 'stato', 'nella', 'ha'],
	pt: ['os', 'as', 'do', 'da', 'dos', 'das', 'em', 'um', 'uma', 'com', 'não', 'por', 'para', 'foi', 'seu', 'sua', 'mais', 'ao', 'pelo', 'são']
};
const ALLOWED = new Set(['nl', 'en']);
const MIN_HITS = 4; // fewer function words than this: too little text to judge

const lookup = new Map<string, string[]>();
for (const [lang, ws] of Object.entries(WORDS))
	for (const w of ws) lookup.set(w, [...(lookup.get(w) ?? []), lang]);

/** The bio's language ('nl', 'en', 'fr', …), or null when there's too little text to tell. */
export function bioLanguage(text: string): string | null {
	const score: Record<string, number> = {};
	let hits = 0;
	for (const w of text.toLowerCase().split(/[^\p{L}']+/u)) {
		const langs = lookup.get(w.replace(/^[ldjmnst]'|^qu'/, '')); // l'album → album, d'un → un
		if (!langs) continue;
		hits++;
		for (const l of langs) score[l] = (score[l] ?? 0) + 1 / langs.length; // shared words count less
	}
	if (hits < MIN_HITS) return null;
	return Object.entries(score).sort((a, b) => b[1] - a[1])[0][0];
}

/** The bio with only its Dutch and English paragraphs (judged one by one: a "1. … 2. …" bio of
 *  several same-named artists can mix languages, e.g. Stuart: Dutch producer in English, then a
 *  Brazilian band in Portuguese). Paragraphs too short to judge stay when something else stayed,
 *  or when the whole text can't be judged either. '' = nothing left to show. */
export function bioFilter(text: string | null | undefined): string {
	const t = text?.trim() ?? '';
	if (!t) return '';
	const paras = t.split(/\n\s*\n/);
	const langs = paras.map((p) => bioLanguage(p));
	const kept = paras.filter((_, i) => langs[i] !== null && ALLOWED.has(langs[i]!));
	if (!kept.length) return langs.every((l) => l === null) && bioLanguage(t) === null ? t : '';
	return paras.filter((_, i) => langs[i] === null || ALLOWED.has(langs[i]!)).join('\n\n');
}
