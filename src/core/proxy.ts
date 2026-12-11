/**
 * Links through the Plumcast web proxy (proxy/worker.ts, a Cloudflare Worker). The browser can't read http://
 * providers from an https page and providers send no CORS headers, so on the web every provider URL goes
 * through the proxy. The target stays readable in the path, so relative links in HLS playlists keep working:
 *
 *   http://example.com:8080/live/u/p/1.m3u8
 *   → https://<proxy>/<access code>/http/example.com:8080/live/u/p/1.m3u8
 */

/** Access codes: long enough not to be guessed, and safe in a URL path. */
export const ACCESS_CODE = /^[A-Za-z0-9_-]{16,128}$/;

/** The proxied link for a provider URL, or the URL unchanged when it isn't http(s). */
export function proxiedUrl(proxyBase: string, code: string, url: string): string {
  let target: URL;
  try {
    target = new URL(url);
  } catch {
    return url;
  }
  if (target.protocol !== 'http:' && target.protocol !== 'https:') return url;
  return `${proxyBase.replace(/\/+$/, '')}/${code}/${target.protocol.slice(0, -1)}/${target.host}${target.pathname}${target.search}`;
}

/** The access code and target of a proxy request path, or null when the path isn't one. */
export function parseProxyPath(pathname: string, search: string): { code: string; target: URL } | null {
  const match = /^\/([^/]+)\/(https?)\/([^/?#]+)(\/[^?#]*)?$/.exec(pathname);
  if (!match) return null;
  const [, code, scheme, host, rest] = match;
  try {
    const target = new URL(`${scheme}://${host}${rest ?? '/'}${search}`);
    return target.host === host.toLowerCase() || target.host === host ? { code, target } : null;
  } catch {
    return null;
  }
}

/**
 * Targets the proxy refuses: anything on the local or a private network (the proxy must never be a way in
 * there), literal IPv6 addresses (rare for providers, hard to check) and other proxies on workers.dev.
 */
export function isBlockedHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/\.$/, '');
  if (host.startsWith('[')) return true;
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) return true;
  if (host.endsWith('.workers.dev')) return true;
  const ip = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (!ip) return false;
  const [a, b] = [Number(ip[1]), Number(ip[2])];
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    a >= 224
  );
}

/**
 * The address the proxy actually fetches. Cloudflare Workers refuse bare IP addresses (error 1003), and
 * providers send streams on to exactly those (`http://203.0.113.7/hls/…`). sslip.io names resolve to the IP
 * in them (`203-0-113-7.sslip.io` → 203.0.113.7); stream servers don't check the name. Check
 * `isBlockedHost` on the real address first.
 */
export function fetchableUrl(url: URL): URL {
  if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(url.hostname)) return url;
  const out = new URL(url.href);
  out.hostname = `${url.hostname.replace(/\./g, '-')}.sslip.io`;
  return out;
}

/** An HLS playlist (to rewrite), not an M3U channel list (which the app reads itself and must stay as sent). */
export function isHlsPlaylist(text: string): boolean {
  return text.trimStart().startsWith('#EXTM3U') && /#EXT-X-(TARGETDURATION|STREAM-INF|MEDIA-SEQUENCE|MEDIA:|KEY|MAP)/.test(text);
}

/**
 * Every link in an HLS playlist, made absolute against the address it really came from (after redirects:
 * Xtream sends live links on to a load balancer) and then proxied.
 */
export function rewritePlaylist(text: string, baseUrl: string, toProxy: (url: string) => string): string {
  const resolve = (link: string) => {
    try {
      return toProxy(new URL(link, baseUrl).href);
    } catch {
      return link;
    }
  };
  return text
    .split(/\r?\n/)
    .map((line) => {
      const trimmed = line.trim();
      if (!trimmed) return line;
      if (trimmed.startsWith('#')) return line.replace(/URI="([^"]*)"/g, (_m, link: string) => `URI="${resolve(link)}"`);
      return resolve(trimmed);
    })
    .join('\n');
}

// ---- Replay pieces with short-lived links ----
// Some Xtream servers give each piece of a replay's HLS playlist a link that dies ~60 s after the playlist was
// handed out (Nova TV, probe 2026-12-11). Apple's player reads a finished playlist once, so every piece it had not
// loaded by then answered 404 and the replay held. The proxy points each piece at "this playlist, piece N" instead
// and looks up the piece's current link when it is asked for.

/** Query parameter the proxy adds to a replay playlist's address to mean one of its pieces. */
export const PIECE_PARAM = 'plumcast-piece';

/** An Xtream replay playlist: `/timeshift/USER/PASS/MINUTES/START/ID.m3u8`. */
export function isReplayPlaylist(url: URL): boolean {
  return /\/timeshift\/[^/]+\/[^/]+\/\d+\/[^/]+\/[^/]+\.m3u8$/i.test(url.pathname);
}

/** A request for piece N of a replay playlist: the playlist's own address and N; null otherwise. */
export function pieceRequest(target: URL): { playlist: URL; index: number } | null {
  const raw = target.searchParams.get(PIECE_PARAM);
  if (raw === null || !/^\d{1,5}$/.test(raw) || !isReplayPlaylist(target)) return null;
  const playlist = new URL(target.href);
  playlist.searchParams.delete(PIECE_PARAM);
  if (!playlist.search || playlist.search === '?') playlist.search = '';
  return { playlist, index: Number(raw) };
}

/** The piece links of a playlist (lines that aren't tags), in order. */
function pieceLines(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('#'));
}

/** Piece N's current link in a playlist, made absolute against the address the playlist really came from. */
export function pieceLink(text: string, index: number, baseUrl: string): URL | null {
  const line = pieceLines(text)[index];
  if (line === undefined) return null;
  try {
    return new URL(line, baseUrl);
  } catch {
    return null;
  }
}

/**
 * A finished replay playlist (with #EXT-X-ENDLIST) with each piece pointed at "`playlist`, piece N" through the
 * proxy. Anything else gets the usual rewrite.
 */
export function rewriteReplayPlaylist(text: string, playlist: URL, baseUrl: string, toProxy: (url: string) => string): string {
  if (!/#EXT-X-ENDLIST/.test(text)) return rewritePlaylist(text, baseUrl, toProxy);
  let index = 0;
  return text
    .split(/\r?\n/)
    .map((line) => {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) return line;
      const piece = new URL(playlist.href);
      piece.searchParams.set(PIECE_PARAM, String(index++));
      return toProxy(piece.href);
    })
    .join('\n');
}
