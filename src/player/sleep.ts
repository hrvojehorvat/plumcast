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

/** What's on in the live player, for "End of programme" (null in movies and replays, or without a guide). */
export interface SleepGuide {
  nowEnd: number;
  next: { title: string; end: number } | null;
}

/** Which sleep dialog is open over the player. */
export type SleepMenu = 'none' | 'picker' | 'custom' | 'permission';

interface SleepUi {
  menu: SleepMenu;
  guide: SleepGuide | null;
}

let ui: SleepUi = { menu: 'none', guide: null };
const uiListeners = new Set<() => void>();
const setUi = (patch: Partial<SleepUi>) => {
  ui = { ...ui, ...patch };
  uiListeners.forEach((l) => l());
};
const subscribeUi = (l: () => void) => {
  uiListeners.add(l);
  return () => uiListeners.delete(l);
};

export function useSleepUi(): SleepUi {
  return useSyncExternalStore(subscribeUi, () => ui, () => ui);
}

export const sleepUi = {
  get: () => ui,
  open: (menu: Exclude<SleepMenu, 'none'> = 'picker') => setUi({ menu }),
  close: () => setUi({ menu: 'none' }),
  /** The live player reports what's on; others report null. Unchanged values don't notify. */
  setGuide(guide: SleepGuide | null) {
    const same = guide === ui.guide || (guide && ui.guide && guide.nowEnd === ui.guide.nowEnd && guide.next?.end === ui.guide.next?.end && guide.next?.title === ui.guide.next?.title);
    if (!same) setUi({ guide });
  },
};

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
