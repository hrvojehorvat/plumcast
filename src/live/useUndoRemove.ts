import { useCallback, useEffect, useRef, useState } from 'react';
import { restoreToList, type RemovedChannel } from '../data/live';

/** How long "Removed · Undo" stays. */
export const UNDO_MS = 5000;

export interface LastRemoved {
  removed: RemovedChannel;
  name: string;
}

/**
 * The last removed channel, for 5 s. A newer removal replaces it (the older one stays removed).
 * `onExpire` runs when the time is up on its own (not after undo or clear).
 */
export function useUndoRemove(onExpire?: () => void) {
  const [last, setLast] = useState<LastRemoved | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const expire = useRef(onExpire);
  useEffect(() => {
    expire.current = onExpire;
  });

  const stop = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  };
  useEffect(() => stop, []);

  const show = useCallback((removed: RemovedChannel, name: string) => {
    stop();
    setLast({ removed, name });
    timer.current = setTimeout(() => {
      timer.current = null;
      setLast(null);
      expire.current?.();
    }, UNDO_MS);
  }, []);

  const clear = useCallback(() => {
    stop();
    setLast(null);
  }, []);

  /** Puts the channel back; returns it, or null when there was nothing to undo. */
  const undo = useCallback(async (): Promise<RemovedChannel | null> => {
    if (!last) return null;
    stop();
    setLast(null);
    await restoreToList(last.removed);
    return last.removed;
  }, [last]);

  return { last, show, undo, clear };
}
