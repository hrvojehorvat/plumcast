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

/** The APK a release carries; only this repo's release downloads count (src/data/updates.ts downloads it). */
export interface ApkAsset {
  url: string;
  /** Bytes, as GitHub lists them; the download is kept only at exactly this size. */
  size: number;
}

export const APK_NAME = 'plumcast.apk';
export const APK_URL_PREFIX = 'https://github.com/hrvojehorvat/plumcast/releases/download/';

/** `plumcast.apk` of GitHub's "latest release" answer, or null (missing, another host, no size). */
export function latestReleaseApk(json: unknown): ApkAsset | null {
  if (!json || typeof json !== 'object') return null;
  const assets = (json as { assets?: unknown }).assets;
  if (!Array.isArray(assets)) return null;
  for (const a of assets) {
    if (!a || typeof a !== 'object') continue;
    const { name, browser_download_url: url, size } = a as { name?: unknown; browser_download_url?: unknown; size?: unknown };
    if (name !== APK_NAME || typeof url !== 'string' || !url.startsWith(APK_URL_PREFIX) || url.includes('..')) continue;
    if (typeof size !== 'number' || !Number.isInteger(size) || size <= 0) continue;
    return { url, size };
  }
  return null;
}

/** Saved APK asset (settings text) back to an object; null when it isn't one. */
export function parseApkAsset(text: string | null): ApkAsset | null {
  if (!text) return null;
  try {
    const a = JSON.parse(text) as { url?: unknown; size?: unknown };
    return latestReleaseApk({ assets: [{ name: APK_NAME, browser_download_url: a.url, size: a.size }] });
  } catch {
    return null;
  }
}

/** 0–100 for "Downloading… 42%"; the server's total when it sends one, else the size GitHub listed. */
export function downloadPercent(written: number, total: number, expected: number): number {
  const of = total > 0 ? total : expected;
  if (!(of > 0) || !(written > 0)) return 0;
  return Math.min(100, Math.floor((written / of) * 100));
}

/** Where the update download is (src/data/updates.ts). */
export type UpdateDownloadStatus = 'idle' | 'downloading' | 'ready' | 'failed';

/**
 * What pressing the update button does. `canInstall`: this build can download and open Android's installer
 * (the native module). Without it (web) the button opens the link; never on Android, where Android TV takes
 * a link "successfully" with a stub that only shows a toast, so the press looked like it did nothing.
 */
export function updateStep(canInstall: boolean, status: UpdateDownloadStatus): 'link' | 'wait' | 'install' | 'download' {
  if (!canInstall) return 'link';
  if (status === 'downloading') return 'wait';
  if (status === 'ready') return 'install';
  return 'download';
}

/** The update button: label (message key + values), icon, and whether it is busy (grey, presses ignored, still focusable). */
export function updateButton(download: { status: UpdateDownloadStatus; percent: number }): {
  key: 'home.updateDownload' | 'home.updateDownloading' | 'home.updateInstall';
  values?: { p: number };
  icon: 'download' | 'check';
  busy: boolean;
} {
  if (download.status === 'downloading') return { key: 'home.updateDownloading', values: { p: download.percent }, icon: 'download', busy: true };
  if (download.status === 'ready') return { key: 'home.updateInstall', icon: 'check', busy: false };
  return { key: 'home.updateDownload', icon: 'download', busy: false };
}

/**
 * Whether the update button shows. It stays while a check runs (Check now, or Download asking GitHub for the
 * APK): taking it away and back moved the remote's focus off it and put it after Check now in D-pad order.
 */
export function updateOffered(latest: string | null, current: string): boolean {
  return !!latest && isNewer(latest, current);
}
