/**
 * Whether replays play as HLS in Apple's own player: only in Apple's browsers without Media Source (iPhones before
 * iOS 17.1). Everywhere else replays go as `.ts` through mpegts.js (Media Source, or ManagedMediaSource on the iPhone),
 * because only that path passes the bytes through src/core/tsRepair.ts: Apple's player held the picture at every
 * hole in a recording for as long as the hole lasted, and nothing can be repaired inside it.
 * Chrome on the Mac says vendor "Google Inc." even if it can play HLS itself, so it stays on the `.ts` path.
 */
let cached: boolean | null = null;

export function appleHls(): boolean {
  if (cached !== null) return cached;
  try {
    const apple = typeof navigator !== 'undefined' && /apple/i.test(navigator.vendor ?? '');
    const mediaSource = typeof self !== 'undefined' && (typeof self.MediaSource === 'function' || typeof (self as { ManagedMediaSource?: unknown }).ManagedMediaSource === 'function');
    const video = apple && !mediaSource && typeof document !== 'undefined' ? document.createElement('video') : null;
    cached = !!video && video.canPlayType('application/vnd.apple.mpegurl') !== '';
  } catch {
    cached = false;
  }
  return cached;
}
