/**
 * "In use on another device" (Xtream only). The account info (`player_api.php`) says how many streams the
 * account has open (`active_cons`) and may open (`max_connections`). It only means something while Plumcast
 * plays nothing itself: while it plays, the open stream is ours. Right after ours ends, the server may still
 * count it for a while, so readings that soon after are not taken. Only the latest reading counts, and only
 * while it is fresh.
 */
export const BUSY_CHECK_EVERY_MS = 30_000;
/** After our own video ends, the server may still count its stream this long. */
export const IGNORE_AFTER_OWN_MS = 20_000;
/** A reading older than this says nothing any more (two missed checks and a margin). */
export const READING_FRESH_MS = 75_000;

export interface BusyReading {
  playlistId: number;
  active: number;
  max: number;
  at: number;
}

/** Whether a reading taken now can be trusted: none of our videos on screen, and ours ended long enough ago. */
export function canRead(now: number, videosOnScreen: number, lastVideoEndedAt: number | null): boolean {
  if (videosOnScreen > 0) return false;
  return lastVideoEndedAt === null || now - lastVideoEndedAt >= IGNORE_AFTER_OWN_MS;
}

/** Whether another device uses all of the playlist's streams, by the latest fresh reading. No limit (0) = never. */
export function isBusy(reading: BusyReading | null, playlistId: number, now: number): boolean {
  if (!reading || reading.playlistId !== playlistId) return false;
  if (now - reading.at > READING_FRESH_MS) return false;
  return reading.max > 0 && reading.active >= reading.max;
}
