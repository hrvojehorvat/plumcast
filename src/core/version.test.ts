import { describe, expect, it } from 'vitest';
import { APK_URL_PREFIX, downloadPercent, isNewer, latestReleaseApk, latestReleaseVersion, parseApkAsset, parseVersion, shouldCheck, UPDATE_CHECK_EVERY_MS, updateButton, updateOffered, updateStep } from './version';

describe('versions', () => {
  it('reads app versions and release tags', () => {
    expect(parseVersion('1.5.0')).toEqual([1, 5, 0]);
    expect(parseVersion('v1.10.2')).toEqual([1, 10, 2]);
    expect(parseVersion('v1.6.0-beta')).toBeNull();
    expect(parseVersion('latest')).toBeNull();
    expect(parseVersion(undefined)).toBeNull();
  });

  it('compares number by number, not as text', () => {
    expect(isNewer('v1.10.0', '1.9.0')).toBe(true);
    expect(isNewer('v1.6.0', '1.5.0')).toBe(true);
    expect(isNewer('v2.0.0', '1.9.9')).toBe(true);
    expect(isNewer('v1.5.0', '1.5.0')).toBe(false);
    expect(isNewer('v1.4.0', '1.5.0')).toBe(false);
  });

  it('never calls something unreadable an update', () => {
    expect(isNewer('nonsense', '1.5.0')).toBe(false);
    expect(isNewer('v1.6.0', '')).toBe(false);
  });
});

describe('the latest release answer', () => {
  it('takes the tag of a published release', () => {
    expect(latestReleaseVersion({ tag_name: 'v1.6.0', draft: false, prerelease: false })).toBe('1.6.0');
  });

  it('ignores drafts, pre-releases, odd tags and errors', () => {
    expect(latestReleaseVersion({ tag_name: 'v1.6.0', prerelease: true })).toBeNull();
    expect(latestReleaseVersion({ tag_name: 'v1.6.0', draft: true })).toBeNull();
    expect(latestReleaseVersion({ tag_name: 'test-build' })).toBeNull();
    expect(latestReleaseVersion({ message: 'API rate limit exceeded' })).toBeNull();
    expect(latestReleaseVersion(null)).toBeNull();
  });
});

describe('how often it checks by itself', () => {
  it('checks once every 12 h', () => {
    expect(shouldCheck(null, 1_000)).toBe(true);
    expect(shouldCheck(0, UPDATE_CHECK_EVERY_MS - 1)).toBe(false);
    expect(shouldCheck(0, UPDATE_CHECK_EVERY_MS)).toBe(true);
  });

  it('checks again when the clock went back (a last check "in the future")', () => {
    expect(shouldCheck(10 * UPDATE_CHECK_EVERY_MS, 1_000)).toBe(true);
  });
});

describe('the APK of the latest release', () => {
  const apk = { name: 'plumcast.apk', browser_download_url: 'https://github.com/hrvojehorvat/plumcast/releases/download/v1.7.2/plumcast.apk', size: 80_000_000 };

  it('takes plumcast.apk with its size', () => {
    expect(latestReleaseApk({ assets: [{ name: 'notes.txt' }, apk] })).toEqual({ url: apk.browser_download_url, size: 80_000_000 });
  });

  it('ignores other hosts, other files and missing sizes', () => {
    expect(latestReleaseApk({ assets: [{ ...apk, browser_download_url: 'https://evil.example/plumcast.apk' }] })).toBeNull();
    expect(latestReleaseApk({ assets: [{ ...apk, browser_download_url: 'https://github.com/someone/plumcast/releases/download/v1/plumcast.apk' }] })).toBeNull();
    expect(latestReleaseApk({ assets: [{ ...apk, browser_download_url: `${APK_URL_PREFIX}../../x/plumcast.apk` }] })).toBeNull();
    expect(latestReleaseApk({ assets: [{ ...apk, name: 'other.apk' }] })).toBeNull();
    expect(latestReleaseApk({ assets: [{ ...apk, size: 0 }] })).toBeNull();
    expect(latestReleaseApk({ tag_name: 'v1.7.2' })).toBeNull();
    expect(latestReleaseApk(null)).toBeNull();
  });

  it('reads back what was saved', () => {
    const a = latestReleaseApk({ assets: [apk] });
    expect(parseApkAsset(JSON.stringify(a))).toEqual(a);
    expect(parseApkAsset('{"url":"https://evil.example/plumcast.apk","size":5}')).toBeNull();
    expect(parseApkAsset('not json')).toBeNull();
    expect(parseApkAsset(null)).toBeNull();
  });
});

describe('download progress', () => {
  it('uses the server total, else the listed size', () => {
    expect(downloadPercent(42, 100, 999)).toBe(42);
    expect(downloadPercent(50, -1, 200)).toBe(25);
    expect(downloadPercent(0, 100, 100)).toBe(0);
    expect(downloadPercent(150, 100, 100)).toBe(100);
    expect(downloadPercent(10, -1, 0)).toBe(0);
  });
});

describe('the update button', () => {
  it('never opens the link on Android: download, wait, install', () => {
    expect(updateStep(true, 'idle')).toBe('download');
    expect(updateStep(true, 'failed')).toBe('download');
    expect(updateStep(true, 'downloading')).toBe('wait');
    expect(updateStep(true, 'ready')).toBe('install');
  });

  it('opens the link only where nothing can install (web)', () => {
    expect(updateStep(false, 'idle')).toBe('link');
    expect(updateStep(false, 'ready')).toBe('link');
  });

  it('is busy (grey, presses ignored) only while downloading, with a download icon, not a chevron', () => {
    expect(updateButton({ status: 'idle', percent: 0 })).toEqual({ key: 'home.updateDownload', icon: 'download', busy: false });
    expect(updateButton({ status: 'downloading', percent: 42 })).toEqual({ key: 'home.updateDownloading', values: { p: 42 }, icon: 'download', busy: true });
    expect(updateButton({ status: 'ready', percent: 100 })).toEqual({ key: 'home.updateInstall', icon: 'check', busy: false });
    expect(updateButton({ status: 'failed', percent: 0 })).toEqual({ key: 'home.updateDownload', icon: 'download', busy: false });
  });
});

describe('when the update button shows', () => {
  it('shows for a newer release, whatever the check is doing', () => {
    expect(updateOffered('1.8.1', '1.8.0')).toBe(true);
  });

  it('hides when there is nothing newer or nothing known', () => {
    expect(updateOffered('1.8.0', '1.8.0')).toBe(false);
    expect(updateOffered('1.7.2', '1.8.0')).toBe(false);
    expect(updateOffered(null, '1.8.0')).toBe(false);
  });
});
