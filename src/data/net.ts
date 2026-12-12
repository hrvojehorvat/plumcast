import { Platform } from 'react-native';
import type { FetchLike } from '../core/http';
import { ACCESS_CODE, proxiedUrl } from '../core/proxy';
import { normalizeServer } from '../core/xtream';

/**
 * Development login from .env.local (gitignored). Only read in dev builds:
 * `__DEV__` is false in release builds, so the minifier drops these values entirely.
 */
export const DEV_LOGIN = __DEV__
  ? {
      server: process.env.EXPO_PUBLIC_DEV_XTREAM_URL ?? '',
      username: process.env.EXPO_PUBLIC_DEV_XTREAM_USER ?? '',
      password: process.env.EXPO_PUBLIC_DEV_XTREAM_PASS ?? '',
    }
  : null;

const DEV_PROXY = __DEV__ ? `http://127.0.0.1:${process.env.EXPO_PUBLIC_DEV_PROXY_PORT || 8787}` : '';
const devOrigin = (() => {
  const server = DEV_LOGIN?.server ? normalizeServer(DEV_LOGIN.server) : null;
  return server ? /^https?:\/\/[^/]+/i.exec(server)?.[0] ?? null : null;
})();

/**
 * The web app's proxy (proxy/worker.ts, spec .ai/specs/web-app.md): its address comes with the build
 * (EXPO_PUBLIC_WEB_PROXY_URL, public), the access code is typed once and kept in this browser.
 * Android never uses it: the app reads providers directly.
 */
export const WEB_PROXY = Platform.OS === 'web' ? (process.env.EXPO_PUBLIC_WEB_PROXY_URL ?? '').replace(/\/+$/, '') : '';
const CODE_KEY = 'plumcast.proxyCode';
/** Hosts that answer browsers themselves (the update check). */
const DIRECT = /^https:\/\/(api\.)?github\.com\//i;

/** True in the browser without the web proxy: only the dev server from .env.local works (dev proxy). */
export const BROWSER_DEV = Platform.OS === 'web' && !WEB_PROXY;

let proxyCode: string | null = (() => {
  if (!WEB_PROXY) return null;
  try {
    const saved = localStorage.getItem(CODE_KEY);
    return saved && ACCESS_CODE.test(saved) ? saved : null;
  } catch {
    return null;
  }
})();
const codeListeners = new Set<() => void>();

export const proxyAccess = {
  /** The app needs a code before it can reach any provider. */
  needsCode: () => !!WEB_PROXY && !proxyCode,
  subscribe(listener: () => void) {
    codeListeners.add(listener);
    return () => void codeListeners.delete(listener);
  },
  /** Asks the proxy whether the code is right; saves it when it is. */
  async tryCode(typed: string): Promise<'ok' | 'wrong' | 'offline'> {
    const code = typed.trim();
    if (!ACCESS_CODE.test(code)) return 'wrong';
    try {
      const res = await fetch(`${WEB_PROXY}/${code}/ping`);
      if (res.status === 401) return 'wrong';
      if (!res.ok) return 'offline';
    } catch {
      return 'offline';
    }
    setCode(code);
    return 'ok';
  },
  /** The proxy refused the saved code (it was changed): ask again. */
  forget: () => setCode(null),
};

function setCode(code: string | null) {
  proxyCode = code;
  try {
    if (code) localStorage.setItem(CODE_KEY, code);
    else localStorage.removeItem(CODE_KEY);
  } catch {
    // private mode without storage: the code lasts for this visit
  }
  codeListeners.forEach((l) => l());
}

/**
 * In the browser, the address to load a provider URL from: the .env.local server through the local dev
 * proxy, everything else through the web proxy. Android (and data:/blob: links) stay as they are.
 */
export function routeUrl(url: string): string {
  if (Platform.OS !== 'web') return url;
  if (devOrigin && url.toLowerCase().startsWith(devOrigin.toLowerCase())) return DEV_PROXY + url.slice(devOrigin.length);
  if (WEB_PROXY && proxyCode && /^https?:\/\//i.test(url) && !DIRECT.test(url)) return proxiedUrl(WEB_PROXY, proxyCode, url);
  return url;
}

/** One check at a time, however many requests got a 401 together. */
let codeCheck: Promise<void> | null = null;

/**
 * A 401 through the proxy: the proxy refusing the code (it was changed), or the provider refusing the account (the
 * proxy passes the provider's answers on). Only the first asks for the code again, so the proxy is asked whether the
 * saved code is still right; a provider refusal stays a provider error (a login problem, not the code screen).
 */
function recheckCode(code: string): Promise<void> {
  codeCheck ??= fetch(`${WEB_PROXY}/${code}/ping`)
    .then((res) => {
      if (res.status === 401 && proxyCode === code) proxyAccess.forget();
    })
    .catch(() => undefined)
    .finally(() => {
      codeCheck = null;
    });
  return codeCheck;
}

export const appFetch: FetchLike = async (url, init) => {
  const routed = routeUrl(url);
  const res = await fetch(routed, init);
  if (res.status === 401 && WEB_PROXY && proxyCode && routed.startsWith(WEB_PROXY)) void recheckCode(proxyCode);
  return res;
};
