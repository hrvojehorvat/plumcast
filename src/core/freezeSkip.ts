/**
 * Replays in Apple's own player (iPhone, Safari): this provider's recordings have holes (parts never recorded, often
 * ~10 s), and Apple's player holds the last picture for the whole hole while its time runs on and it still says
 * "playing" (measured with AVPlayer on Masterchef, NOVA TV ᴴᴰ 2026-12-10 22:25). Chrome's path repairs the bytes
 * (src/core/tsRepair.ts); inside Apple's player nothing can be repaired, so the page jumps over the hole instead:
 * no new picture for STILL_MS while the time runs → jump STEP_S ahead, again until pictures come (the hole's end is
 * unknown). Measured in AVPlayer: 10 s holds became ~3.5 s, skipping at most ~1 s of the programme.
 * - Only after a picture was seen in the current mode: if iOS's full screen player sends no picture callbacks, the
 *   watch then never acts instead of jumping on and on.
 * - At most MAX_JUMPS per hold, never into the last seconds (the end of the replay is the replay player's job).
 * - Loading (readyState below "future data") is not a hole: the player waits for data, nothing to jump over.
 */
export const STILL_MS = 700;
export const STEP_S = 2;
export const MAX_JUMPS = 15;
/** The time must have run this far past the last picture: a picture can stand for a moment in a still scene. */
const RUN_S = 0.5;
const END_MARGIN_S = 3;

export interface FreezeState {
  /** A picture arrived since the stream (re)started or full screen opened/closed. */
  sawPicture: boolean;
  /** When the last new picture arrived (ms) and the media time then (s). */
  pictureAt: number;
  timeAtPicture: number;
  /** Jumps since the last new picture. */
  jumps: number;
}

export interface MediaNow {
  now: number;
  currentTime: number;
  duration: number;
  playing: boolean;
  /** HTMLMediaElement.readyState. */
  readyState: number;
}

export const freshFreeze = (now: number): FreezeState => ({ sawPicture: false, pictureAt: now, timeAtPicture: 0, jumps: 0 });

/** Where to jump (media seconds), or null: no hold to cross. */
export function freezeJump(s: FreezeState, m: MediaNow): number | null {
  if (!s.sawPicture || !m.playing || m.readyState < 3 || s.jumps >= MAX_JUMPS) return null;
  if (m.now - s.pictureAt < STILL_MS || m.currentTime - s.timeAtPicture < RUN_S) return null;
  const to = m.currentTime + STEP_S;
  if (Number.isFinite(m.duration) && to > m.duration - END_MARGIN_S) return null;
  return to;
}
