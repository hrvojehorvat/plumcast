// Plumcast web proxy: a Cloudflare Worker that lets the web app at app.plumcast.mrvoje.com read the user's own
// provider. Browsers block http:// providers on an https page and providers send no CORS headers; this
// forwards GET/HEAD requests and passes the answer back with the headers the browser needs. It stores and
// logs nothing. HLS playlists get their links rewritten so the pieces come through here too.
// Request: /<ACCESS_CODE>/<http|https>/<host[:port]>/<path>?<query> (src/core/proxy.ts). Setup: .ai/docs/proxy.md.
import { ACCESS_CODE, fetchableUrl, isBlockedHost, isHlsPlaylist, parseProxyPath, proxiedUrl, rewritePlaylist } from '../src/core/proxy';

export interface Env {
  /** Secret (`wrangler secret put ACCESS_CODE`): without it every request is refused. */
  ACCESS_CODE?: string;
  /** Comma-separated origins allowed to call (wrangler.toml); localhost is always allowed for development. */
  ALLOWED_ORIGINS?: string;
}

const DEFAULT_ORIGINS = 'https://app.plumcast.mrvoje.com';
const LOCAL_ORIGIN = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;
const PASS_REQUEST = ['range', 'accept', 'user-agent', 'if-range'];
const PASS_RESPONSE = ['content-type', 'content-length', 'content-range', 'accept-ranges', 'last-modified', 'etag', 'cache-control'];
/** Playlists are tiny; a bigger "m3u" is a channel list and passes through untouched. */
const MAX_PLAYLIST_BYTES = 1_000_000;
const MAX_REDIRECTS = 5;

function sameSecret(a: string, b: string): boolean {
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return diff === 0;
}

function originAllowed(origin: string, env: Env): boolean {
  if (LOCAL_ORIGIN.test(origin)) return true;
  return (env.ALLOWED_ORIGINS ?? DEFAULT_ORIGINS).split(',').some((o) => o.trim() === origin);
}

interface Head {
  chunks: Uint8Array[];
  done: boolean;
  reader: ReadableStreamDefaultReader<Uint8Array>;
}

/** Reads a body until it ends or passes `limit` bytes, without ever waiting for more than that. */
async function readUpTo(body: ReadableStream<Uint8Array>, limit: number): Promise<Head> {
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return { chunks, done: true, reader };
    chunks.push(value);
    size += value.byteLength;
    if (size > limit) return { chunks, done: false, reader };
  }
}

function concat(chunks: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(chunks.reduce((n, c) => n + c.byteLength, 0));
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.byteLength;
  }
  return out;
}

/** The chunks already read, then the rest of the body. */
function replay({ chunks, done, reader }: Head): ReadableStream<Uint8Array> {
  return new ReadableStream({
    async pull(controller) {
      const next = chunks.shift();
      if (next) return controller.enqueue(next);
      if (done) return controller.close();
      const r = await reader.read();
      if (r.done) controller.close();
      else controller.enqueue(r.value);
    },
    cancel: (reason) => reader.cancel(reason),
  });
}

function text(status: number, message: string, headers?: Headers): Response {
  headers ??= new Headers();
  headers.set('content-type', 'text/plain; charset=utf-8');
  return new Response(message, { status, headers });
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    // <video src> and <img> send no Origin; fetch/XHR do, and then it must be ours.
    const origin = request.headers.get('origin');
    if (origin && !originAllowed(origin, env)) return text(403, 'Origin not allowed.');

    // nosniff + sandbox: nothing passed through can run as a page on the proxy's address.
    const headers = new Headers({
      'cross-origin-resource-policy': 'cross-origin',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
      'content-security-policy': 'sandbox',
      'referrer-policy': 'no-referrer',
    });
    if (origin) {
      headers.set('access-control-allow-origin', origin);
      headers.set('vary', 'Origin');
      headers.set('access-control-expose-headers', 'Content-Length, Content-Range, Accept-Ranges');
    }
    if (request.method === 'OPTIONS') {
      headers.set('access-control-allow-methods', 'GET, HEAD');
      headers.set('access-control-allow-headers', 'Range, Accept, If-Range');
      headers.set('access-control-max-age', '86400');
      return new Response(null, { status: 204, headers });
    }
    if (request.method !== 'GET' && request.method !== 'HEAD') return text(405, 'Only GET and HEAD.', headers);

    const secret = env.ACCESS_CODE ?? '';
    if (!ACCESS_CODE.test(secret)) return text(500, 'Proxy not set up: ACCESS_CODE is missing or too short.', headers);
    // The web app checks a typed code here before using it; nothing is fetched.
    const ping = /^\/([^/]+)\/ping$/.exec(url.pathname);
    if (ping) return sameSecret(ping[1], secret) ? new Response(null, { status: 204, headers }) : text(401, 'Wrong access code.', headers);
    const parsed = parseProxyPath(url.pathname, url.search);
    if (!parsed) return text(404, 'Not a proxy link.', headers);
    if (!sameSecret(parsed.code, secret)) return text(401, 'Wrong access code.', headers);
    if (isBlockedHost(parsed.target.hostname)) return text(403, 'This address is not allowed.', headers);

    const upstreamHeaders = new Headers();
    for (const name of PASS_REQUEST) {
      const value = request.headers.get(name);
      if (value) upstreamHeaders.set(name, value);
    }

    // Redirects are followed here, hop by hop: providers send streams on to a load balancer, often a bare IP
    // (fetched by an sslip.io name, see fetchableUrl), and every hop must pass the same address check.
    let upstream: Response | null = null;
    let at = parsed.target;
    try {
      for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
        upstream = await fetch(fetchableUrl(at).href, { method: request.method, headers: upstreamHeaders, redirect: 'manual' });
        const location = upstream.headers.get('location');
        if (upstream.status < 300 || upstream.status >= 400 || !location) break;
        const next = new URL(location, at);
        if ((next.protocol !== 'http:' && next.protocol !== 'https:') || isBlockedHost(next.hostname)) return text(403, 'This address is not allowed.', headers);
        await upstream.body?.cancel();
        upstream = null;
        at = next;
      }
    } catch {
      return text(502, 'The proxy could not reach the server.', headers);
    }
    if (!upstream) return text(508, 'Too many redirects.', headers);
    for (const name of PASS_RESPONSE) {
      const value = upstream.headers.get(name);
      if (value && name !== 'cache-control') headers.set(name, value);
    }

    const type = upstream.headers.get('content-type') ?? '';
    const length = Number(upstream.headers.get('content-length') ?? 0);
    const finalUrl = at.href;
    const maybePlaylist = /mpegurl/i.test(type) || /\.m3u8$/i.test(parsed.target.pathname) || /\.m3u8$/i.test(new URL(finalUrl).pathname);
    if (request.method === 'GET' && upstream.ok && upstream.body && maybePlaylist && length <= MAX_PLAYLIST_BYTES) {
      const head = await readUpTo(upstream.body, MAX_PLAYLIST_BYTES);
      if (head.done) {
        const body = new TextDecoder().decode(concat(head.chunks));
        if (isHlsPlaylist(body)) {
          headers.delete('content-length');
          const base = `${url.protocol}//${url.host}`;
          return new Response(rewritePlaylist(body, finalUrl, (link) => proxiedUrl(base, secret, link)), { status: upstream.status, headers });
        }
      }
      // Not a playlist after all (or bigger than one, e.g. an endless stream): pass on what was read, then the rest.
      return new Response(replay(head), { status: upstream.status, headers });
    }
    return new Response(request.method === 'HEAD' ? null : upstream.body, { status: upstream.status, headers });
  },
};
