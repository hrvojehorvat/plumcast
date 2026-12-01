/** An audio or subtitle track as the player reports it (spec .ai/specs/quality-and-tracks.md). */
export interface MediaTrack {
  /** The player's own number for the track; pass it back to choose it. */
  index: number;
  title?: string;
  language?: string;
  selected?: boolean;
}

/** Language names in their own language: the viewer looks for "Deutsch", not "German". */
const NAMES: Record<string, string> = {
  en: 'English', de: 'Deutsch', hr: 'Hrvatski', sr: 'Srpski', bs: 'Bosanski', sl: 'Slovenščina', mk: 'Македонски',
  sq: 'Shqip', it: 'Italiano', fr: 'Français', es: 'Español', pt: 'Português', nl: 'Nederlands', pl: 'Polski',
  cs: 'Čeština', sk: 'Slovenčina', hu: 'Magyar', ro: 'Română', bg: 'Български', el: 'Ελληνικά', tr: 'Türkçe',
  ru: 'Русский', uk: 'Українська', ar: 'العربية', sv: 'Svenska', da: 'Dansk', no: 'Norsk', fi: 'Suomi',
  ja: '日本語', zh: '中文', ko: '한국어', hi: 'हिन्दी', he: 'עברית', fa: 'فارسی',
};

/** Three-letter codes (ISO 639-2, both B and T forms) as streams often carry them. */
const THREE: Record<string, string> = {
  eng: 'en', ger: 'de', deu: 'de', hrv: 'hr', scr: 'hr', srp: 'sr', scc: 'sr', bos: 'bs', slv: 'sl', mac: 'mk', mkd: 'mk',
  alb: 'sq', sqi: 'sq', ita: 'it', fre: 'fr', fra: 'fr', spa: 'es', por: 'pt', dut: 'nl', nld: 'nl', pol: 'pl',
  cze: 'cs', ces: 'cs', slo: 'sk', slk: 'sk', hun: 'hu', rum: 'ro', ron: 'ro', bul: 'bg', gre: 'el', ell: 'el', tur: 'tr',
  rus: 'ru', ukr: 'uk', ara: 'ar', swe: 'sv', dan: 'da', nor: 'no', nob: 'no', nno: 'no', fin: 'fi',
  jpn: 'ja', chi: 'zh', zho: 'zh', kor: 'ko', hin: 'hi', heb: 'he', per: 'fa', fas: 'fa',
};

/** "en", "eng", "en-US", "EN" → "en"; empty or undetermined ("und", "mis", "zxx") → null. Unknown codes are kept. */
export function languageCode(code: string | undefined): string | null {
  const base = (code ?? '').trim().toLowerCase().split(/[-_]/)[0] ?? '';
  if (!base || base === 'und' || base === 'mis' || base === 'mul' || base === 'zxx') return null;
  if (base === 'nb' || base === 'nn') return 'no';
  return THREE[base] ?? base;
}

export function languageName(code: string | undefined): string | null {
  const c = languageCode(code);
  return c ? (NAMES[c] ?? null) : null;
}

/**
 * What each track is called in the picker: its title, else its language's name, else its language code, else
 * null (the player shows "Track N"). Repeated names get a number ("English", "English 2") so they can be told apart.
 */
export function trackLabels(tracks: readonly MediaTrack[]): (string | null)[] {
  const base = tracks.map((tr) => {
    const title = tr.title?.trim();
    if (title && title.toLowerCase() !== (tr.language ?? '').trim().toLowerCase()) return title;
    return languageName(tr.language) ?? languageCode(tr.language);
  });
  const seen = new Map<string, number>();
  return base.map((label) => {
    if (!label) return null;
    const n = (seen.get(label) ?? 0) + 1;
    seen.set(label, n);
    return n === 1 ? label : `${label} ${n}`;
  });
}

/** Subtitles chosen Off: remembered like a language. */
export const SUBTITLES_OFF = 'off';

/**
 * The language to remember for a picked track ("deu" → "de"); null when the track names no language.
 * Use it for prefs, then pickTrack() on the next stream.
 */
export function rememberedLanguage(track: MediaTrack | undefined): string | null {
  return track ? languageCode(track.language) : null;
}

/** The first track in this language (any spelling of its code), or undefined when the stream has none. */
export function pickTrack(tracks: readonly MediaTrack[], lang: string | null): number | undefined {
  const want = languageCode(lang ?? undefined);
  if (!want) return undefined;
  return tracks.find((tr) => languageCode(tr.language) === want)?.index;
}

/**
 * Which subtitle track a new stream starts with: none when the viewer chose Off (or never chose), else the
 * remembered language's track, or none when the stream doesn't have it.
 */
export function startSubtitles(tracks: readonly MediaTrack[], lang: string | null): number | null {
  if (!lang || lang === SUBTITLES_OFF) return null;
  return pickTrack(tracks, lang) ?? null;
}
