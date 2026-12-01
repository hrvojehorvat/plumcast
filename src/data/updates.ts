import { requireOptionalNativeModule } from 'expo';
import Constants from 'expo-constants';
import { Directory, File, Paths } from 'expo-file-system';
import { useEffect, useSyncExternalStore } from 'react';
import { AppState, Linking, Platform } from 'react-native';
import { getJson } from '../core/http';
import {
  type ApkAsset,
  downloadPercent,
  isNewer,
  latestReleaseApk,
  latestReleaseVersion,
  parseApkAsset,
  shouldCheck,
  UPDATE_CHECK_EVERY_MS,
  type UpdateDownloadStatus,
  updateOffered,
  updateStep,
} from '../core/version';
import { getSetting, setSetting } from './db';
import { appFetch } from './net';
import { getPrefs, prefsLoaded, subscribePrefs } from './prefs';

/**
 * Settings → About → Check for updates: asks GitHub which release is the latest (one request, nothing sent but
 * the request itself) and says when it is newer than this app (src/core/version.ts for the rules). The Home pill
 * and Settings then offer Download → Downloading… % → Install (.ai/specs/in-app-install.md): only when the user
 * presses it, the APK goes into the app cache, and Install opens Android's installer, where the user confirms.
 * Nothing is ever downloaded or installed by itself. Web (and a build without the module) keeps the plain link.
 */
export const LATEST_RELEASE_URL = 'https://api.github.com/repos/hrvojehorvat/plumcast/releases/latest';
/** Where the newest APK is (redirects to the latest GitHub release). */
export const DOWNLOAD_URL = 'https://mrvoje.com/plumcast.apk';

/**
 * Opens the APK link: web only (updateStep). False when nothing can open it: then the caller says where to type
 * it instead.
 */
export const openDownload = (): Promise<boolean> => Linking.openURL(DOWNLOAD_URL).then(() => true, () => false);

const CHECKED_AT = 'update.checkedAt';
const LATEST = 'update.latest';
const APK = 'update.apk';

export interface UpdateDownload {
  /** idle: Download; downloading: Downloading… %; ready: Install; failed: "Download failed" + Download again. */
  status: UpdateDownloadStatus;
  percent: number;
}

export interface UpdateState {
  /** idle: not checked yet; failed: the last check got no answer. */
  status: 'idle' | 'checking' | 'current' | 'available' | 'failed';
  /** The newest release found ("1.6.0"), or null. */
  latest: string | null;
  /** Its plumcast.apk, or null (an older saved check, or a release without it: then the link). */
  apk: ApkAsset | null;
  download: UpdateDownload;
}

const NO_DOWNLOAD: UpdateDownload = { status: 'idle', percent: 0 };

/** This app's version. Dev builds may pretend to be older (EXPO_PUBLIC_DEV_APP_VERSION in .env.local) to see the pill. */
export const appVersion = (): string =>
  (__DEV__ ? process.env.EXPO_PUBLIC_DEV_APP_VERSION : undefined) || (Constants.expoConfig?.version ?? '');

let state: UpdateState = { status: 'idle', latest: null, apk: null, download: NO_DOWNLOAD };
const listeners = new Set<() => void>();
function set(next: UpdateState) {
  state = next;
  listeners.forEach((l) => l());
}
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};

export function useUpdateState(): UpdateState {
  return useSyncExternalStore(subscribe, () => state, () => state);
}

/** A new answer keeps the download only when it is still about the same release. */
const fromLatest = (latest: string | null, apk: ApkAsset | null): UpdateState => {
  const download = latest === state.latest && apk?.url === state.apk?.url ? state.download : NO_DOWNLOAD;
  return latest
    ? { status: isNewer(latest, appVersion()) ? 'available' : 'current', latest, apk, download }
    : { status: 'idle', latest: null, apk: null, download: NO_DOWNLOAD };
};

let running: Promise<void> | null = null;

/**
 * Checks when it's time (12 h since the last check), or always with `force` (Check now). Off in Settings: no
 * request; a forced check still runs (the user asked).
 */
export function checkForUpdates({ force = false }: { force?: boolean } = {}): Promise<void> {
  if (running) return running;
  running = (async () => {
    try {
      // The saved switch, not the default: someone who turned it off gets no request, not even at start.
      await prefsLoaded;
      if (!force && !getPrefs().updateCheck) return;
      const last = Number(await getSetting(CHECKED_AT)) || null;
      // After a restart within the 12 h: show what the last check found, without asking again.
      if (state.status === 'idle') set(fromLatest(await getSetting(LATEST), parseApkAsset(await getSetting(APK))));
      if (!force && !shouldCheck(last, Date.now())) return;
      set({ ...state, status: 'checking' });
      const json = await getJson(appFetch, LATEST_RELEASE_URL, { timeoutMs: 15_000 });
      const latest = latestReleaseVersion(json);
      if (!latest) throw new Error('No release version');
      const apk = latestReleaseApk(json);
      await setSetting(CHECKED_AT, String(Date.now()));
      await setSetting(LATEST, latest);
      await setSetting(APK, apk ? JSON.stringify(apk) : null);
      set(fromLatest(latest, apk));
    } catch {
      // No answer (offline, GitHub's limit): say so in Settings, try again at the next chance.
      set({ ...state, status: 'failed' });
    } finally {
      running = null;
    }
  })();
  return running;
}

/** Mounted once in the root layout: at start, on return to the app, and every 12 h while it is open. */
export function useUpdateWatch() {
  useEffect(() => {
    // An APK left from an earlier download (installed by now, or abandoned) only takes space.
    removeDownloads();
    void checkForUpdates();
    const every = setInterval(() => void checkForUpdates(), UPDATE_CHECK_EVERY_MS);
    const app = AppState.addEventListener('change', (s) => {
      if (s === 'active') void checkForUpdates();
    });
    // Switched on in Settings: check now (the 12 h rule still applies).
    let on = getPrefs().updateCheck;
    const offPrefs = subscribePrefs(() => {
      const now = getPrefs().updateCheck;
      if (now && !on) void checkForUpdates();
      on = now;
    });
    return () => {
      clearInterval(every);
      app.remove();
      offPrefs();
    };
  }, []);
}

// ---- Download and install (.ai/specs/in-app-install.md) ----

interface Native {
  install(fileUri: string): boolean;
}
const native = Platform.OS === 'android' ? requireOptionalNativeModule<Native>('PlumcastUpdate') : null;

/** Dev web only: walks through the states without a real download (EXPO_PUBLIC_DEV_APP_VERSION to see them). */
const FAKE = __DEV__ && Platform.OS === 'web';

const downloadDir = () => new Directory(Paths.cache, 'update');
let readyFile: File | null = null;

function removeDownloads() {
  if (!native) return;
  try {
    const dir = downloadDir();
    if (dir.exists) dir.delete();
  } catch {
    // Not there or busy: the next start tries again.
  }
  readyFile = null;
}

function setDownload(download: UpdateDownload) {
  set({ ...state, download });
}

/** Whether this build downloads and installs itself (Android with the module); otherwise the link (web). */
const canInstall = () => FAKE || !!native;

/**
 * The button on the Home pill and in Settings: Download → Downloading… (presses ignored) → Install. False when
 * the installer (or, on web, the link) couldn't be opened: the caller shows the Downloader hint.
 */
export function pressUpdate(): Promise<boolean> {
  switch (updateStep(canInstall(), state.download.status)) {
    case 'link':
      return openDownload();
    case 'wait':
      return Promise.resolve(true);
    case 'install':
      return Promise.resolve(install());
    default:
      return download().then(() => true);
  }
}

export { updateButton } from '../core/version';

/** Whether a newer Plumcast is known: the Home pill and the Settings button show (also while a check runs). */
export const hasUpdate = (s: UpdateState): boolean => updateOffered(s.latest, appVersion());

let downloading: Promise<void> | null = null;

/** One download at a time: a second press while it starts (or asks GitHub) joins the first. */
function download(): Promise<void> {
  downloading ??= runDownload().finally(() => {
    downloading = null;
  });
  return downloading;
}

async function runDownload(): Promise<void> {
  setDownload({ status: 'downloading', percent: 0 });
  if (FAKE) {
    for (let p = 10; p <= 100; p += 10) {
      await new Promise((r) => setTimeout(r, 300));
      setDownload({ status: 'downloading', percent: p });
    }
    setDownload({ status: 'ready', percent: 100 });
    return;
  }
  // Only an older saved check lacks the APK (saved before 1.7.2): ask GitHub now instead of opening the link.
  if (!state.apk) {
    await checkForUpdates({ force: true });
    setDownload({ status: 'downloading', percent: 0 });
  }
  const version = state.latest;
  const apk = state.apk;
  if (!apk || !version) return setDownload({ status: 'failed', percent: 0 });
  try {
    removeDownloads();
    const dir = downloadDir();
    dir.create({ intermediates: true, idempotent: true });
    const target = new File(dir, `plumcast-${version}.apk`);
    let shown = 0;
    const file = await File.downloadFileAsync(apk.url, target, {
      idempotent: true,
      onProgress: ({ bytesWritten, totalBytes }) => {
        const percent = downloadPercent(bytesWritten, totalBytes, apk.size);
        if (percent !== shown && state.latest === version) {
          shown = percent;
          setDownload({ status: 'downloading', percent });
        }
      },
    });
    // A newer release appeared meanwhile: this one is stale.
    if (state.latest !== version) return removeDownloads();
    // Cut off or something else: never hand Android a partial file.
    if (file.size !== apk.size) throw new Error(`APK size ${file.size}, expected ${apk.size}`);
    readyFile = file;
    setDownload({ status: 'ready', percent: 100 });
  } catch (error) {
    console.warn('Plumcast update download failed', error);
    removeDownloads();
    if (state.latest === version) setDownload({ status: 'failed', percent: 0 });
  }
}

function install(): boolean {
  if (FAKE) {
    setDownload(NO_DOWNLOAD);
    return true;
  }
  if (!native || !readyFile?.exists) {
    // Gone (cache cleared): start over.
    readyFile = null;
    setDownload(NO_DOWNLOAD);
    return true;
  }
  try {
    return native.install(readyFile.uri);
  } catch {
    return false;
  }
}
