/**
 * Live TV: what to do when a channel drops. A drop is an error, the stream ending (a provider that allows one
 * stream per account ends the older one cleanly when another device starts), or the picture standing still.
 * - Before the first picture: one quiet retry (the previous stream may still count for a moment), then the
 *   player's "Try again" card. A channel that never plays is offline or refused.
 * - Once the picture was on: never give up while the channel stays open. Reconnect at once, then wait a
 *   little longer after each failed try (RECONNECT_DELAYS_MS), up to 5 s between tries. A picture resets it.
 */
export const FIRST_RETRY_MS = 1500;
export const RECONNECT_DELAYS_MS = [300, 1000, 2000, 5000];
/** The picture stood still this long while it should play: the stream is gone. */
export const STUCK_MS = 10_000;

export function createLiveReconnect() {
  let played = false;
  let tries = 0;
  return {
    /** The picture is on screen. */
    pictureUp() {
      played = true;
      tries = 0;
    },
    /** The stream dropped; returns the delay before reconnecting, or null = give up. */
    drop(): number | null {
      if (!played) return tries++ === 0 ? FIRST_RETRY_MS : null;
      const delay = RECONNECT_DELAYS_MS[Math.min(tries, RECONNECT_DELAYS_MS.length - 1)];
      tries++;
      return delay;
    },
    /** Whether the picture was on since the channel opened (a drop then shows "Reconnecting…"). */
    hasPlayed() {
      return played;
    },
    /** The user asked to try again: start over. */
    reset() {
      played = false;
      tries = 0;
    },
  };
}

/**
 * Whether a playing live stream has stood still too long (lastMovedAt = when its position last moved).
 * Only once its position was seen moving: some players report no progress for a live stream at all
 * (Media3 with MPEG-TS, which has no length), and those must not count as stuck; their drops still
 * arrive as an error or the stream's end.
 */
export function isStuck(nowMs: number, lastMovedAt: number, seenMoving: boolean, stuckMs = STUCK_MS): boolean {
  return seenMoving && nowMs - lastMovedAt >= stuckMs;
}
