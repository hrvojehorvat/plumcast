/**
 * Apple's browsers (Safari on the Mac and iPhone, and every iPhone browser: all use Apple's engine) play HLS in Apple's
 * own player. Replays then go as HLS through that player: it plays this provider's `.m3u8` replays cleanly, while the
 * `.ts` replay can only go through mpegts.js and Media Source, the iPhone's weakest path (src/core/catchup.ts).
 * Chrome on the Mac says vendor "Google Inc." even if it can play HLS itself, so it stays on the `.ts` path.
 */
let cached: boolean | null = null;

export function appleHls(): boolean {
  if (cached !== null) return cached;
  try {
    const apple = typeof navigator !== 'undefined' && /apple/i.test(navigator.vendor ?? '');
    const video = apple && typeof document !== 'undefined' ? document.createElement('video') : null;
    cached = !!video && video.canPlayType('application/vnd.apple.mpegurl') !== '';
  } catch {
    cached = false;
  }
  return cached;
}
