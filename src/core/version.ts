/**
 * App versions for the update check (src/data/updates.ts): "1.5.0" or a release tag "v1.5.0". Only plain
 * X.Y.Z counts; anything else (a test tag, "v1.6.0-beta") is ignored, so it never shows as an update.
 */
export type Version = readonly [number, number, number];

export function parseVersion(text: unknown): Version | null {
  if (typeof text !== 'string') return null;
  const m = /^v?(\d{1,4})\.(\d{1,4})\.(\d{1,4})$/.exec(text.trim());
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

/** Whether `latest` is a newer version than `current`; false when either can't be read. */
export function isNewer(latest: unknown, current: unknown): boolean {
  const a = parseVersion(latest);
  const b = parseVersion(current);
  if (!a || !b) return false;
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] > b[i];
  return false;
}

/** The version of GitHub's "latest release" answer (`tag_name`), or null. */
export function latestReleaseVersion(json: unknown): string | null {
  if (!json || typeof json !== 'object') return null;
  const r = json as { tag_name?: unknown; draft?: unknown; prerelease?: unknown };
  if (r.draft === true || r.prerelease === true) return null;
  const v = parseVersion(r.tag_name);
  return v ? v.join('.') : null;
}

/** Check at most this often by itself (Check now always may). */
export const UPDATE_CHECK_EVERY_MS = 12 * 3_600_000;

export function shouldCheck(lastCheckedAt: number | null, now: number): boolean {
  return lastCheckedAt === null || !(now - lastCheckedAt < UPDATE_CHECK_EVERY_MS) || now < lastCheckedAt;
}
