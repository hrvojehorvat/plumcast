import { describe, expect, it } from 'vitest';
import { PIECE_PARAM, fetchableUrl, isBlockedHost, isHlsPlaylist, isReplayPlaylist, parseProxyPath, pieceLink, pieceRequest, proxiedUrl, rewritePlaylist, rewriteReplayPlaylist } from './proxy';

const BASE = 'https://proxy.example.workers.dev';
const CODE = 'abcdefghijklmnop';

describe('proxiedUrl / parseProxyPath', () => {
  it('keeps the target readable, port and query included, and reads it back', () => {
    const link = proxiedUrl(`${BASE}/`, CODE, 'http://tv.example.com:8080/live/u/p/1.m3u8?token=x');
    expect(link).toBe(`${BASE}/${CODE}/http/tv.example.com:8080/live/u/p/1.m3u8?token=x`);
    const url = new URL(link);
    const parsed = parseProxyPath(url.pathname, url.search);
    expect(parsed?.code).toBe(CODE);
    expect(parsed?.target.href).toBe('http://tv.example.com:8080/live/u/p/1.m3u8?token=x');
  });

  it('leaves non-http links alone', () => {
    expect(proxiedUrl(BASE, CODE, 'data:image/png;base64,xx')).toBe('data:image/png;base64,xx');
    expect(proxiedUrl(BASE, CODE, 'not a url')).toBe('not a url');
  });

  it('rejects paths that are not proxy links', () => {
    expect(parseProxyPath('/', '')).toBeNull();
    expect(parseProxyPath(`/${CODE}/ftp/host/x`, '')).toBeNull();
    expect(parseProxyPath(`/${CODE}/http/user@host/x`, '')).toBeNull();
  });
});

describe('isBlockedHost', () => {
  it('blocks local and private networks', () => {
    for (const host of ['localhost', 'a.localhost', '127.0.0.1', '10.0.0.5', '192.168.1.1', '172.20.0.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '[::1]', 'nas.local', 'x.workers.dev']) {
      expect(isBlockedHost(host), host).toBe(true);
    }
  });
  it('allows public hosts', () => {
    for (const host of ['tv.example.com', '8.8.8.8', '172.32.0.1', '100.128.0.1']) expect(isBlockedHost(host), host).toBe(false);
  });
});

describe('playlists', () => {
  it('tells HLS playlists from M3U channel lists', () => {
    expect(isHlsPlaylist('#EXTM3U\n#EXT-X-TARGETDURATION:10\n#EXTINF:10,\n1.ts')).toBe(true);
    expect(isHlsPlaylist('#EXTM3U\n#EXTINF:-1 tvg-id="a",Channel\nhttp://x/1.ts')).toBe(false);
  });

  it('proxies every link, resolved against the address after redirects', () => {
    const text = [
      '#EXTM3U',
      '#EXT-X-TARGETDURATION:10',
      '#EXT-X-KEY:METHOD=AES-128,URI="key.bin"',
      '#EXTINF:10,',
      '/hls/abc/1.ts',
      '#EXTINF:10,',
      'http://lb.example.com:8000/hls/abc/2.ts?t=1',
    ].join('\n');
    const out = rewritePlaylist(text, 'http://lb.example.com:8000/live/u/p/1.m3u8', (u) => proxiedUrl(BASE, CODE, u)).split('\n');
    expect(out[2]).toBe(`#EXT-X-KEY:METHOD=AES-128,URI="${BASE}/${CODE}/http/lb.example.com:8000/live/u/p/key.bin"`);
    expect(out[4]).toBe(`${BASE}/${CODE}/http/lb.example.com:8000/hls/abc/1.ts`);
    expect(out[6]).toBe(`${BASE}/${CODE}/http/lb.example.com:8000/hls/abc/2.ts?t=1`);
  });
});

describe('fetchableUrl', () => {
  it('names bare IPs through sslip.io, keeping port, path and query', () => {
    expect(fetchableUrl(new URL('http://103.121.48.85:9090/movie/u/p/1.mkv?x=1')).href).toBe('http://103-121-48-85.sslip.io:9090/movie/u/p/1.mkv?x=1');
    expect(fetchableUrl(new URL('http://tv.example.com/x')).href).toBe('http://tv.example.com/x');
  });
});

describe('replay pieces with short-lived links', () => {
  const playlist = new URL('http://tv.example:8080/timeshift/me/pw/60/2026-12-11:12-00/81.m3u8');
  const text = '#EXTM3U\n#EXT-X-TARGETDURATION:60\n#EXT-X-PLAYLIST-TYPE:VOD\n#EXTINF:60.0,\n/hls/aaa\n#EXTINF:60.0,\n/hls/bbb\n#EXT-X-ENDLIST\n';

  it('knows replay playlists and their piece requests', () => {
    expect(isReplayPlaylist(playlist)).toBe(true);
    expect(isReplayPlaylist(new URL('http://tv.example:8080/live/me/pw/81.m3u8'))).toBe(false);
    const piece = new URL(playlist.href);
    piece.searchParams.set(PIECE_PARAM, '1');
    expect(pieceRequest(piece)).toEqual({ playlist, index: 1 });
    expect(pieceRequest(playlist)).toBeNull();
    piece.searchParams.set(PIECE_PARAM, 'x');
    expect(pieceRequest(piece)).toBeNull();
  });

  it('points each piece of a finished replay playlist at the playlist', () => {
    const out = rewriteReplayPlaylist(text, playlist, 'http://lb.example/x/81.m3u8', (u) => `P(${u})`).split('\n');
    expect(out[4]).toBe(`P(${playlist.href}?${PIECE_PARAM}=0)`);
    expect(out[6]).toBe(`P(${playlist.href}?${PIECE_PARAM}=1)`);
    expect(out[7]).toBe('#EXT-X-ENDLIST');
  });

  it('finds the current link of a piece', () => {
    expect(pieceLink(text, 1, 'http://lb.example/x/81.m3u8')?.href).toBe('http://lb.example/hls/bbb');
    expect(pieceLink(text, 2, 'http://lb.example/x/81.m3u8')).toBeNull();
  });

  it('leaves a playlist without an end to the usual rewrite', () => {
    const live = text.replace('#EXT-X-ENDLIST\n', '');
    expect(rewriteReplayPlaylist(live, playlist, 'http://lb.example/x/81.m3u8', (u) => `P(${u})`).split('\n')[4]).toBe('P(http://lb.example/hls/aaa)');
  });
});
