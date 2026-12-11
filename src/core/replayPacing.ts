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
