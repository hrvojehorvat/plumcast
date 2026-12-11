/** Pacing of browser replays (src/player/pacedLoader.ts): how far ahead of playback to read a `.ts` replay. */

/** Below this much video ahead, always read (a wrong length guess must never starve the picture). */
const MIN_AHEAD_S = 15;
/** Bytes may run this much ahead of the average rate: busy scenes take more than the average. */
const RATE_HEADROOM = 1.25;

/** Seconds of video buffered ahead of the playing position. */
export function secondsAhead(media: { buffered: { length: number; start(i: number): number; end(i: number): number }; currentTime: number }): number {
  const { buffered, currentTime } = media;
  for (let i = 0; i < buffered.length; i++) {
    if (buffered.start(i) <= currentTime + 0.5 && currentTime <= buffered.end(i)) return buffered.end(i) - currentTime;
  }
  return 0;
}

/**
 * Whether to wait before reading more. The video's buffer shows new data only after mpegts.js has processed it, so
 * reading by it alone overshoots by a minute or more, and the long pause that follows lets the server drop the
 * connection. With the stream's size and length known, reading also stops once the bytes reach `aheadS` past the
 * playing position (by the average rate, with headroom for busy scenes), which keeps reads small and steady.
 */
export function shouldWait(ahead: number, received: number, bytesPerSecond: number | null, currentTime: number, aheadS: number): boolean {
  if (ahead < MIN_AHEAD_S) return false;
  if (ahead > aheadS) return true;
  return bytesPerSecond !== null && received > bytesPerSecond * RATE_HEADROOM * (currentTime + aheadS);
}

/** Most video a browser keeps ahead (bytes): Chrome refuses more than ~150 MB per video buffer, iPhones less. */
export const MAX_AHEAD_BYTES = 80 * 1024 * 1024;
/** Read-ahead (seconds) when the buffer level isn't known. */
export const DEFAULT_AHEAD_S = 60;

/**
 * Seconds to read ahead: the Movie buffer level's (src/core/buffer.ts), but no more than MAX_AHEAD_BYTES at the
 * replay's average rate (a 5 Mb/s HD replay: ~2 min; 4K less), and never below MIN_AHEAD_S + 15.
 */
export function aheadSeconds(levelAheadS: number, bytesPerSecond: number | null): number {
  const byBytes = bytesPerSecond ? MAX_AHEAD_BYTES / bytesPerSecond : Infinity;
  return Math.max(MIN_AHEAD_S + 15, Math.min(levelAheadS, byBytes));
}
