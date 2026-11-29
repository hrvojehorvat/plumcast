import { useEffect } from 'react';
import { AppState } from 'react-native';
import { BUSY_CHECK_EVERY_MS, canRead, isBusy, type BusyReading } from '../core/accountBusy';
import { getJson } from '../core/http';
import { apiUrl, parseAccount } from '../core/xtream';
import { videoActivity } from '../player/videoActivity';
import { appFetch } from '../data/net';
import type { Playlist } from '../data/playlists';
import { loginFor } from '../data/session';
import { activePlaylist, playlistsSnapshot } from '../data/store';

/**
 * Keeps the latest account reading (src/core/accountBusy.ts) for the active Xtream playlist: every 30 s
 * while the app is open and no video plays. The live player asks `accountBusyNow` when it opens.
 */
let latest: BusyReading | null = null;
let running = false;

function readable(): boolean {
  const video = videoActivity.snapshot();
  return AppState.currentState === 'active' && canRead(Date.now(), video.onScreen, video.lastEndedAt);
}

export async function checkAccountBusy(playlist: Playlist | null = activePlaylist(playlistsSnapshot())) {
  if (!playlist || playlist.kind !== 'xtream' || running || !readable()) return;
  running = true;
  try {
    const login = await loginFor(playlist);
    if (!login) return;
    const account = parseAccount(await getJson(appFetch, apiUrl(login), { timeoutMs: 10_000 }));
    // A video that started meanwhile may already count: keep only a reading that is still clean.
    if (readable()) latest = { playlistId: playlist.id, active: account.activeConnections, max: account.maxConnections, at: Date.now() };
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

/** Mounted once in the root layout: the 30 s check while the app is open. */
export function useAccountBusyWatch() {
  useEffect(() => {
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
