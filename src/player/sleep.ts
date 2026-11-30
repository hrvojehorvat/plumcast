import { useSyncExternalStore } from 'react';
import { extendTimer, startTimer, type SleepChoice, type SleepTimer } from '../core/sleepTimer';

/**
 * The sleep timer of the open player (src/core/sleepTimer.ts). It belongs to the player session, not to one
 * player: zapping and switching between live and replay keep it; the player host clears it once no player is
 * open any more.
 */
let timer: SleepTimer | null = null;
const listeners = new Set<() => void>();
const set = (next: SleepTimer | null) => {
  timer = next;
  listeners.forEach((l) => l());
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

export function useSleepTimer(): SleepTimer | null {
  return useSyncExternalStore(subscribe, () => timer, () => timer);
}

export const sleepTimer = {
  get: () => timer,
  /** Starts (or replaces) the timer; false when it can't start ("end of programme" without a guide). */
  start(choice: SleepChoice, programmeEnd: number | null = null, now = Date.now()): boolean {
    const next = startTimer(choice, now, programmeEnd);
    if (next) set(next);
    return next !== null;
  },
  /** "Still watching?" answered: the same period again. */
  extend(nextProgrammeEnd: number | null = null, now = Date.now()) {
    if (timer) set(extendTimer(timer, now, nextProgrammeEnd));
  },
  clear() {
    if (timer) set(null);
  },
};
