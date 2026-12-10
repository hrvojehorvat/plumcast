import { useSyncExternalStore } from 'react';
import { Platform } from 'react-native';
import { DEFAULT_BUFFER_CHOICE, isBufferChoice, type BufferChoice } from '../core/buffer';
import { LANGS, type Lang } from '../core/i18n';
import { DEFAULT_LIVE_DELAY, normalizeLive, prefsForDelay, type LiveDelay } from '../core/liveDelay';
import { cleanCustom, DEFAULT_CUSTOM } from '../core/sleepTimer';
import type { StreamFormat } from '../core/streams';
import { languageCode, SUBTITLES_OFF } from '../core/tracks';
import { getSetting, setSetting } from './db';

/** App-wide preferences, stored in the settings table and kept in memory. */
export interface Prefs {
  /** Moves all guide times by whole hours (for providers whose guide is in the wrong time zone). */
  epgOffsetHours: number;
  /** 24-hour clock ("20:15") or 12-hour ("8:15 PM"). */
  clock24: boolean;
  /** UI language; null = follow the device. */
  lang: Lang | null;
  /** Xtream live channels as MPEG-TS (`.ts`, default) or HLS (`.m3u8`). */
  streamFormat: StreamFormat;
  /** How far behind live, live TV plays (src/core/liveDelay.ts); any delay means HLS. */
  liveDelay: LiveDelay;
  /** Movie stats: resolution, download speed, buffer and stalls in a corner of movies, episodes and replays (Android). */
  playbackStats: boolean;
  /** Live stats: the reserve behind live, drops, speed and picture in a corner of live TV; only while a live delay is on. */
  liveStats: boolean;
  /** How far movies, episodes and replays load ahead: Auto or a fixed level (src/core/buffer.ts). */
  movieBuffer: BufferChoice;
  /** Updates the TV guide by itself when the app is idle; off = only the Update button and Plum. */
  guideAuto: boolean;
  /** Settings → About: ask GitHub now and then whether a newer Plumcast exists (src/data/updates.ts); never installs. */
  updateCheck: boolean;
  /** Settings → Appearance: Dark (default), Light, or Same as device (src/ui/theme.ts). */
  appearance: 'dark' | 'light' | 'device';
  /** Player → Sleep → Custom: the minutes typed last time, offered again (src/core/sleepTimer.ts). */
  sleepCustomMinutes: number;
  /** The sleep timer asked once whether it may turn the TV off (src/player/screenOff.ts); Settings can ask again. */
  sleepAdminAsked: boolean;
  /** Player → Audio: the language picked last (a code like "de"); new streams start in it when they have it. Null = the stream's default. */
  audioLang: string | null;
  /** Player → Subtitles: the language picked last, or "off" (the default) (src/core/tracks.ts). */
  subtitleLang: string;
}

export const EPG_OFFSET_LIMIT = 12;
/**
 * Live default: Android plays MPEG-TS right at live. In the browser short network hiccups froze or dropped
 * live TV, so the web starts on HLS 30 s behind live (Medium), which covers them. Saved choices stay.
 */
const LIVE_DEFAULT = prefsForDelay(Platform.OS === 'web' ? 'medium' : DEFAULT_LIVE_DELAY);
const DEFAULTS: Prefs = { epgOffsetHours: 0, clock24: true, lang: null, ...LIVE_DEFAULT, playbackStats: false, liveStats: false, movieBuffer: DEFAULT_BUFFER_CHOICE, guideAuto: true, updateCheck: true, appearance: 'dark', sleepCustomMinutes: DEFAULT_CUSTOM, sleepAdminAsked: false, audioLang: null, subtitleLang: SUBTITLES_OFF };
const KEY = 'prefs';

let prefs: Prefs = DEFAULTS;
const listeners = new Set<() => void>();
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

export const subscribePrefs = subscribe;

export function usePrefs(): Prefs {
  return useSyncExternalStore(subscribe, () => prefs, () => prefs);
}

export function getPrefs(): Prefs {
  return prefs;
}

let markLoaded: () => void = () => undefined;
/**
 * Resolves once the saved preferences are read (or failed to read). Work that must respect a switch the user
 * turned off (the update check sends a request) waits for this instead of trusting the defaults.
 */
export const prefsLoaded = new Promise<void>((resolve) => {
  markLoaded = resolve;
});

/** Loads saved preferences; the defaults stay if storage can't be read. */
export async function loadPrefs() {
  try {
    const raw = await getSetting(KEY);
    if (raw) prefs = sanitize({ ...DEFAULTS, ...(JSON.parse(raw) as Partial<Prefs>) });
    listeners.forEach((l) => l());
  } catch (error) {
    console.warn('Plumcast preferences could not be read', error);
  } finally {
    markLoaded();
  }
}

export async function setPrefs(patch: Partial<Prefs>) {
  prefs = sanitize({ ...prefs, ...patch });
  listeners.forEach((l) => l());
  try {
    await setSetting(KEY, JSON.stringify(prefs));
  } catch (error) {
    console.warn('Plumcast preferences could not be saved', error);
  }
}

function sanitize(p: Prefs): Prefs {
  const offset = Math.round(Number(p.epgOffsetHours) || 0);
  const live = normalizeLive(p.streamFormat, p.liveDelay);
  return {
    epgOffsetHours: Math.max(-EPG_OFFSET_LIMIT, Math.min(EPG_OFFSET_LIMIT, offset)),
    clock24: p.clock24 !== false,
    lang: p.lang && LANGS.includes(p.lang) ? p.lang : null,
    streamFormat: live.streamFormat,
    liveDelay: live.liveDelay,
    playbackStats: p.playbackStats === true,
    liveStats: p.liveStats === true,
    movieBuffer: isBufferChoice(p.movieBuffer) ? p.movieBuffer : DEFAULT_BUFFER_CHOICE,
    guideAuto: p.guideAuto !== false,
    updateCheck: p.updateCheck !== false,
    appearance: p.appearance === 'light' || p.appearance === 'device' ? p.appearance : 'dark',
    sleepCustomMinutes: cleanCustom(p.sleepCustomMinutes),
    sleepAdminAsked: p.sleepAdminAsked === true,
    audioLang: languageCode(typeof p.audioLang === 'string' ? p.audioLang : undefined),
    subtitleLang: (typeof p.subtitleLang === 'string' && p.subtitleLang !== SUBTITLES_OFF ? languageCode(p.subtitleLang) : null) ?? SUBTITLES_OFF,
  };
}
