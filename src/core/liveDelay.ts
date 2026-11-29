import type { StreamFormat } from './streams';

/**
 * Live delay (Settings → Playback): live TV plays this far behind live, so a drop (another device took
 * the account's connection, a weak line) is covered by video already loaded. It needs HLS: the server
 * keeps the last minute of a channel as 10 s pieces, so the player can start behind live and load that
 * minute faster than real time. MPEG-TS arrives only as fast as it is broadcast, with nothing to load ahead.
 * The provider we measured keeps 60 s, so Maximum stays a little below that (the oldest piece is about to go).
 */
export const LIVE_DELAYS = ['off', 'small', 'medium', 'large', 'max'] as const;
export type LiveDelay = (typeof LIVE_DELAYS)[number];
export const DEFAULT_LIVE_DELAY: LiveDelay = 'off';

const DELAY_MS: Record<LiveDelay, number> = { off: 0, small: 15_000, medium: 30_000, large: 45_000, max: 55_000 };

export function liveDelayMs(delay: LiveDelay): number {
  return DELAY_MS[delay] ?? 0;
}

export function isLiveDelay(value: unknown): value is LiveDelay {
  return typeof value === 'string' && (LIVE_DELAYS as readonly string[]).includes(value);
}

/** Stored settings, made consistent: an unknown delay is Off, and any delay means HLS. */
export function normalizeLive(format: unknown, delay: unknown): { liveDelay: LiveDelay; streamFormat: StreamFormat } {
  const liveDelay = isLiveDelay(delay) ? delay : DEFAULT_LIVE_DELAY;
  return { liveDelay, streamFormat: format === 'm3u8' || liveDelay !== 'off' ? 'm3u8' : 'ts' };
}

/** Choosing a delay: any delay needs HLS; Off goes back to MPEG-TS. */
export function prefsForDelay(delay: LiveDelay): { liveDelay: LiveDelay; streamFormat: StreamFormat } {
  return { liveDelay: delay, streamFormat: delay === 'off' ? 'ts' : 'm3u8' };
}

/** Choosing a format: MPEG-TS can't keep a delay, so the delay turns off. */
export function prefsForFormat(format: StreamFormat, delay: LiveDelay): { liveDelay: LiveDelay; streamFormat: StreamFormat } {
  return { streamFormat: format, liveDelay: format === 'ts' ? 'off' : delay };
}

export interface LiveBuffer {
  /** Play this far behind live (ms). */
  targetOffsetMs: number;
  /** The player drifts within these offsets by playing slightly slower or faster, never jumping. */
  minOffsetMs: number;
  maxOffsetMs: number;
  /** Load ahead up to here; live can't load past its edge anyway. */
  aheadMs: number;
  /** A failed piece is retried this many times (about 1 s, 2 s … then every 5 s) while the reserve plays. */
  loadRetries: number;
}

export function liveBuffer(delay: LiveDelay): LiveBuffer | null {
  const target = liveDelayMs(delay);
  if (!target) return null;
  return {
    targetOffsetMs: target,
    minOffsetMs: Math.max(5_000, target - 10_000),
    maxOffsetMs: target + 20_000,
    aheadMs: target + 15_000,
    loadRetries: 30,
  };
}
