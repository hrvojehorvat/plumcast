/**
 * Sleep timer: after a chosen time the player closes and the TV turns off (spec .ai/specs/sleep-timer.md).
 * A minute before the end a "Still watching?" card counts down; any key then starts the same period again.
 * Pure logic, times in unix ms; the player session store lives in src/player/sleep.ts.
 */

/** The fixed choices in the picker, in minutes. */
export const SLEEP_PRESETS = [15, 30, 60] as const;
/** Custom minutes: 1 up to 10 hours. */
export const CUSTOM_MIN = 1;
export const CUSTOM_MAX = 600;
export const DEFAULT_CUSTOM = 45;
/** How long before the end the "Still watching?" card shows. */
export const WARNING_MS = 60_000;
/** "End of programme" with no guide for the next programme extends by this much. */
export const PROGRAMME_FALLBACK_MINUTES = 30;

export type SleepChoice = { kind: 'minutes'; minutes: number } | { kind: 'programme' };

export interface SleepTimer {
  choice: SleepChoice;
  endsAt: number;
}

export type SleepPhase = 'running' | 'warning' | 'done';

/** Whole minutes in the custom range, or null (also for anything that isn't a plain number). */
export function parseMinutes(text: string): number | null {
  const trimmed = text.trim();
  if (!/^\d{1,4}$/.test(trimmed)) return null;
  const n = Number(trimmed);
  return n >= CUSTOM_MIN && n <= CUSTOM_MAX ? n : null;
}

/** A stored custom value made safe (prefs): out of range or not a number → the default. */
export function cleanCustom(value: unknown): number {
  const n = typeof value === 'number' ? Math.round(value) : NaN;
  return n >= CUSTOM_MIN && n <= CUSTOM_MAX ? n : DEFAULT_CUSTOM;
}

/**
 * Starts a timer. "End of programme" needs the end of what's on now; without one (no guide, or it has already
 * ended) there is nothing to start: null.
 */
export function startTimer(choice: SleepChoice, now: number, programmeEnd: number | null = null): SleepTimer | null {
  if (choice.kind === 'minutes') {
    if (!(choice.minutes >= CUSTOM_MIN && choice.minutes <= CUSTOM_MAX)) return null;
    return { choice, endsAt: now + choice.minutes * 60_000 };
  }
  if (programmeEnd === null || programmeEnd <= now) return null;
  return { choice, endsAt: programmeEnd };
}

/**
 * "Still watching?" answered: the same period again from now. "End of programme" runs to the end of the
 * programme after it (`nextProgrammeEnd`), or PROGRAMME_FALLBACK_MINUTES when the guide doesn't know.
 */
export function extendTimer(timer: SleepTimer, now: number, nextProgrammeEnd: number | null = null): SleepTimer {
  if (timer.choice.kind === 'minutes') return { ...timer, endsAt: now + timer.choice.minutes * 60_000 };
  const endsAt = nextProgrammeEnd !== null && nextProgrammeEnd > now ? nextProgrammeEnd : now + PROGRAMME_FALLBACK_MINUTES * 60_000;
  return { ...timer, endsAt };
}

export function sleepPhase(timer: SleepTimer, now: number): SleepPhase {
  const left = timer.endsAt - now;
  if (left <= 0) return 'done';
  return left <= WARNING_MS ? 'warning' : 'running';
}

/** Time left as the card shows it: "0:59", "12:05", "1:00:00"; never negative, rounded up to whole seconds. */
export function formatCountdown(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
}

/**
 * Custom minutes with the remote's ▲▼ (Fire TV remotes have no digits): steps of 5 on the 5-minute grid,
 * single minutes below 5, within 1–600.
 */
export function stepMinutes(value: number, direction: 'up' | 'down'): number {
  const next = direction === 'up' ? (value < 5 ? value + 1 : Math.floor(value / 5) * 5 + 5) : value <= 5 ? value - 1 : Math.ceil(value / 5) * 5 - 5;
  return Math.max(CUSTOM_MIN, Math.min(CUSTOM_MAX, next));
}

/**
 * A digit typed for custom minutes (remote 0–9 or keyboard). The first digit replaces the shown value
 * (`fresh`), later ones append, up to 3 digits; the result stays in 1–600 (0 alone shows as 1).
 */
export function typeDigit(value: number, fresh: boolean, digit: string): number {
  const text = fresh ? digit : `${value}${digit}`;
  const n = Number(text.slice(-3));
  return Math.max(CUSTOM_MIN, Math.min(CUSTOM_MAX, n));
}
