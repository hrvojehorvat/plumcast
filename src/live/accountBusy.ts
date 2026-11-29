import { useEffect, useState, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import { BUSY_CHECK_EVERY_MS, canRead, isBusy, READING_FRESH_MS, type BusyReading } from '../core/accountBusy';
import { getJson } from '../core/http';
import { apiUrl, parseAccount } from '../core/xtream';
import { videoActivity } from '../player/videoActivity';
import { appFetch } from '../data/net';
import type { Playlist } from '../data/playlists';
import { loginFor } from '../data/session';
import { activePlaylist, playlistsSnapshot } from '../data/store';

/**
 * Keeps the latest account reading (src/core/accountBusy.ts) for the active Xtream playlist: every 30 s
 * while the app is open and no video plays. Home shows a small pill while it says busy; the live stats show
 * the reading from just before the player opened.
 */
/**
 * Off unless the build sets EXPO_PUBLIC_ACCOUNT_BUSY=true: some providers always report the account as in use
 * (here 1/1 for hours with nothing playing), and nothing else depends on it. Off = no checks, no Home pill,
 * no stats line.
 */
export const ACCOUNT_BUSY_ENABLED = process.env.EXPO_PUBLIC_ACCOUNT_BUSY === 'true';

let latest: BusyReading | null = null;
let running = false;
const listeners = new Set<() => void>();
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};

function readable(): boolean {
  const video = videoActivity.snapshot();
  return AppState.currentState === 'active' && canRead(Date.now(), video.onScreen, video.lastEndedAt);
}

export async function checkAccountBusy(playlist: Playlist | null = activePlaylist(playlistsSnapshot())) {
  if (!ACCOUNT_BUSY_ENABLED || !playlist || playlist.kind !== 'xtream' || running || !readable()) return;
  running = true;
  try {
    const login = await loginFor(playlist);
    if (!login) return;
    const account = parseAccount(await getJson(appFetch, apiUrl(login), { timeoutMs: 10_000 }));
    // A video that started meanwhile may already count: keep only a reading that is still clean.
    if (readable()) {
      latest = { playlistId: playlist.id, active: account.activeConnections, max: account.maxConnections, at: Date.now() };
      listeners.forEach((l) => l());
    }
  } catch {
    // No reading this time; an old one goes stale by itself.
  } finally {
    running = false;
  }
}

/** Whether another device uses the playlist's streams right now (by the latest fresh reading). */
export function accountBusyNow(playlistId: number): boolean {
  return isBusy(latest, playlistId, Date.now());
}

/** The latest reading for the playlist while it is fresh, else null (for the live stats). */
export function freshReading(playlistId: number): BusyReading | null {
  if (!ACCOUNT_BUSY_ENABLED) return null;
  return latest && latest.playlistId === playlistId && Date.now() - latest.at <= READING_FRESH_MS ? latest : null;
}

/** Re-renders on each new reading: whether another device uses the playlist's streams. */
export function useAccountBusy(playlistId: number | null): boolean {
  const reading = useSyncExternalStore(subscribe, () => latest, () => latest);
  const [, setExpired] = useState(0);
  const busy = ACCOUNT_BUSY_ENABLED && playlistId !== null && accountBusyNow(playlistId);
  // No new reading (a failed check, a video playing): the old one goes stale, and with it the warning.
  useEffect(() => {
    if (!busy || !reading) return;
    const id = setTimeout(() => setExpired((n) => n + 1), Math.max(0, reading.at + READING_FRESH_MS - Date.now()) + 500);
    return () => clearTimeout(id);
  }, [busy, reading]);
  return busy;
}

/** Mounted once in the root layout: the 30 s check while the app is open. */
export function useAccountBusyWatch() {
  useEffect(() => {
    if (!ACCOUNT_BUSY_ENABLED) return;
    void checkAccountBusy();
    const every = setInterval(() => void checkAccountBusy(), BUSY_CHECK_EVERY_MS);
    const app = AppState.addEventListener('change', (state) => {
      if (state === 'active') void checkAccountBusy();
    });
    return () => {
      clearInterval(every);
      app.remove();
    };
  }, []);
}
