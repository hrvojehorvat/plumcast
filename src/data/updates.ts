import Constants from 'expo-constants';
import { useEffect, useSyncExternalStore } from 'react';
import { AppState, Linking } from 'react-native';
import { getJson } from '../core/http';
import { isNewer, latestReleaseVersion, shouldCheck, UPDATE_CHECK_EVERY_MS } from '../core/version';
import { getSetting, setSetting } from './db';
import { appFetch } from './net';
import { getPrefs, prefsLoaded, subscribePrefs } from './prefs';

/**
 * Settings → About → Check for updates: asks GitHub which release is the latest (one request, nothing sent but
 * the request itself) and says when it is newer than this app. Never downloads or installs anything: Home shows
 * a pill with a link, the user installs by hand (src/core/version.ts for the rules).
 */
export const LATEST_RELEASE_URL = 'https://api.github.com/repos/hrvojehorvat/plumcast/releases/latest';
/** Where the newest APK is (redirects to the latest GitHub release). */
export const DOWNLOAD_URL = 'https://mrvoje.com/plumcast.apk';

/**
 * Opens the APK link (Home pill, Settings → About). False when nothing can open a link (many Android TVs):
 * then the caller says where to type it instead.
 */
export const openDownload = (): Promise<boolean> => Linking.openURL(DOWNLOAD_URL).then(() => true, () => false);

const CHECKED_AT = 'update.checkedAt';
const LATEST = 'update.latest';

export interface UpdateState {
  /** idle: not checked yet; failed: the last check got no answer. */
  status: 'idle' | 'checking' | 'current' | 'available' | 'failed';
  /** The newest release found ("1.6.0"), or null. */
  latest: string | null;
}

/** This app's version. Dev builds may pretend to be older (EXPO_PUBLIC_DEV_APP_VERSION in .env.local) to see the pill. */
export const appVersion = (): string =>
  (__DEV__ ? process.env.EXPO_PUBLIC_DEV_APP_VERSION : undefined) || (Constants.expoConfig?.version ?? '');

let state: UpdateState = { status: 'idle', latest: null };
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

const fromLatest = (latest: string | null): UpdateState =>
  latest ? { status: isNewer(latest, appVersion()) ? 'available' : 'current', latest } : { status: 'idle', latest: null };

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
      if (state.status === 'idle') set(fromLatest(await getSetting(LATEST)));
      if (!force && !shouldCheck(last, Date.now())) return;
      set({ ...state, status: 'checking' });
      const latest = latestReleaseVersion(await getJson(appFetch, LATEST_RELEASE_URL, { timeoutMs: 15_000 }));
      if (!latest) throw new Error('No release version');
      await setSetting(CHECKED_AT, String(Date.now()));
      await setSetting(LATEST, latest);
      set(fromLatest(latest));
    } catch {
      // No answer (offline, GitHub's limit): say so in Settings, try again at the next chance.
      set({ status: 'failed', latest: state.latest });
    } finally {
      running = null;
    }
  })();
  return running;
}

/** Mounted once in the root layout: at start, on return to the app, and every 12 h while it is open. */
export function useUpdateWatch() {
  useEffect(() => {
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
