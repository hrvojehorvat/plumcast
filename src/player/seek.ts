import type { Programme } from '../core/epg';

const MINUTE = 60_000;

/** Seek step for repeated ◀/▶ presses: 1 min, then 5 min, then 10 min while the key keeps going. */
export function seekStep(presses: number): number {
  if (presses < 4) return MINUTE;
  if (presses < 8) return 5 * MINUTE;
  return 10 * MINUTE;
}

/** Where a finger / pointer at `x` (px from the track's left edge) is on a track `width` px wide, 0..1. */
export function trackFraction(x: number, width: number): number {
  if (!(width > 0) || !Number.isFinite(x)) return 0;
  return Math.max(0, Math.min(1, x / width));
}

/**
 * Keeps a seek target inside the programme and before "now" (a running programme has no future),
 * on whole minutes (Xtream replay links start on a minute).
 */
export function clampSeek(target: number, programme: Pick<Programme, 'start' | 'end'>, now: number): number {
  const latest = Math.min(programme.end, now) - MINUTE;
  const clamped = Math.max(programme.start, Math.min(target, latest));
  return Math.max(programme.start, Math.floor(clamped / MINUTE) * MINUTE);
}
