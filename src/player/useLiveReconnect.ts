import { useEffect, useRef, useState } from 'react';
import { createLiveReconnect, isStuck } from '../core/liveReconnect';
import { isHlsUrl } from '../core/streams';
import { useLatest } from '../ui/useQuery';

const STUCK_CHECK_EVERY_MS = 2000;

interface Options {
  url: string | null | undefined;
  /** The picture is on screen (arms the stuck check). */
  playing: boolean;
  /** Live and not showing the error: false for a replay, or while the "Try again" card is up. */
  active: boolean;
  /** A drop that will be reconnected; `afterPicture` = the picture had been on (show "Reconnecting…"). */
  onDropped: (afterPicture: boolean) => void;
  /** A channel that never played and failed again: show the error. */
  onGiveUp: () => void;
}

/**
 * Live TV drops, shared by the full-screen player and the Live TV preview (rules: src/core/liveReconnect.ts).
 * A drop is an error, the stream ending (a provider ending the older stream when another device starts one),
 * or the picture standing still; a file among the channels (some M3U lists) ends for real.
 * `attempt` goes into the <Video> key: each reconnect mounts a new stream. Callbacks from an older stream
 * (it may still report an error while the new one mounts) are ignored.
 */
export function useLiveReconnect({ url, playing, active, onDropped, onGiveUp }: Options) {
  const [state, setState] = useState(() => ({ url, attempt: 0, drops: 0, policy: createLiveReconnect() }));
  if (state.url !== url) setState({ url, attempt: 0, drops: 0, policy: createLiveReconnect() });
  const current = state.url === url ? state : null;
  const attempt = current?.attempt ?? 0;
  const drops = current?.drops ?? 0;

  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const latestAttempt = useRef(0);
  const finite = useRef(false);
  const lastMoved = useRef({ at: 0, position: -1, seenMoving: false });
  useEffect(
    () => () => {
      clearTimeout(timer.current);
      timer.current = undefined;
      latestAttempt.current = 0;
      finite.current = false;
    },
    [url],
  );

  const nextAttempt = () => {
    latestAttempt.current += 1;
    setState((s) => (s.url === url ? { ...s, attempt: s.attempt + 1 } : s));
  };

  const drop = (fromAttempt: number) => {
    // Not live (a replay, the error is up), an older stream, or a reconnect already on its way.
    if (!active || !current || fromAttempt !== latestAttempt.current || timer.current !== undefined) return;
    const delay = current.policy.drop();
    if (__DEV__) console.warn('[player] live drop →', delay === null ? 'give up' : `reconnect in ${delay} ms`);
    if (delay === null) {
      onGiveUp();
      return;
    }
    const afterPicture = current.policy.hasPlayed();
    if (afterPicture) setState((s) => (s.url === url ? { ...s, drops: s.drops + 1 } : s));
    onDropped(afterPicture);
    timer.current = setTimeout(() => {
      timer.current = undefined;
      nextAttempt();
    }, delay);
  };

  // The picture standing still: a connection that went quiet (an HLS playlist that stops moving). Only once
  // the position was seen moving: Media3 reports no progress for live MPEG-TS (its drops arrive as the end).
  const dropRef = useLatest(drop);
  useEffect(() => {
    if (!playing || !active) return;
    lastMoved.current = { at: Date.now(), position: -1, seenMoving: false };
    const from = attempt;
    const id = setInterval(() => {
      const m = lastMoved.current;
      if (!finite.current && isStuck(Date.now(), m.at, m.seenMoving)) {
        if (__DEV__) console.warn('[player] live picture stuck');
        dropRef.current(from);
      }
    }, STUCK_CHECK_EVERY_MS);
    return () => clearInterval(id);
  }, [playing, active, attempt, dropRef]);

  return {
    attempt,
    /** Drops after the picture had been on, since the channel opened (live stats). */
    drops,
    /** The picture is on screen. */
    pictureUp: () => current?.policy.pictureUp(),
    /** "Try again" on the error card: start over. */
    retry: () => {
      clearTimeout(timer.current);
      timer.current = undefined;
      current?.policy.reset();
      nextAttempt();
    },
    /** Spread onto the live <Video>. */
    videoProps: {
      onError: () => drop(attempt),
      onEnd: () => {
        if (!finite.current) drop(attempt);
      },
      onProgress: (position: number) => {
        const last = lastMoved.current;
        if (position !== last.position) lastMoved.current = { at: Date.now(), position, seenMoving: last.seenMoving || last.position !== -1 };
      },
      onDuration: (seconds: number) => {
        // Live HLS reports its window (~60 s) as a length: only a non-HLS link with a length is a file.
        if (url && !isHlsUrl(url) && seconds > 0 && Number.isFinite(seconds)) finite.current = true;
      },
    },
  };
}
