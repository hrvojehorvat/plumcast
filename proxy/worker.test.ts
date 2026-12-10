import { afterEach, describe, expect, it, vi } from 'vitest';
import worker from './worker';

const CODE = 'abcdefghijklmnop';
const env = { ACCESS_CODE: CODE, ALLOWED_ORIGINS: 'https://app.plumcast.mrvoje.com' };
const SELF = 'https://plumcast-proxy.x.workers.dev';
const at = (path: string, init?: RequestInit) => worker.fetch(new Request(SELF + path, init), env);
const fromApp = { headers: { origin: 'https://app.plumcast.mrvoje.com' } };

function upstream(body: string, headers: Record<string, string>, url: string) {
  const res = new Response(body, { status: 200, headers });
  Object.defineProperty(res, 'url', { value: url });
  return vi.spyOn(globalThis, 'fetch').mockResolvedValue(res);
}

afterEach(() => vi.restoreAllMocks());

describe('proxy worker', () => {
  it('refuses without a configured code, with a wrong code, from other sites and to private hosts', async () => {
    expect((await worker.fetch(new Request(`${SELF}/${CODE}/http/a.com/x`), {})).status).toBe(500);
    expect((await at('/wrongwrongwrongwrong/http/a.com/x')).status).toBe(401);
    expect((await at(`/${CODE}/http/a.com/x`, { headers: { origin: 'https://evil.example' } })).status).toBe(403);
    expect((await at(`/${CODE}/http/192.168.1.1/x`)).status).toBe(403);
    expect((await at(`/${CODE}/http/a.com/x`, { method: 'POST' })).status).toBe(405);
  });

  it('checks a code on /ping without fetching anything', async () => {
    const spy = vi.spyOn(globalThis, 'fetch');
    expect((await at(`/${CODE}/ping`, fromApp)).status).toBe(204);
    expect((await at('/wrongwrongwrongwrong/ping', fromApp)).status).toBe(401);
    expect(spy).not.toHaveBeenCalled();
  });

  it('answers the preflight for the app', async () => {
    const res = await at(`/${CODE}/http/a.com/x`, { method: 'OPTIONS', ...fromApp });
    expect(res.status).toBe(204);
    expect(res.headers.get('access-control-allow-origin')).toBe('https://app.plumcast.mrvoje.com');
  });

  it('forwards a request with Range and adds CORS + CORP', async () => {
    const spy = upstream('data', { 'content-type': 'video/mp4', 'content-range': 'bytes 0-3/10', 'set-cookie': 'x=1' }, 'http://a.com:8080/movie/u/p/1.mp4');
    const res = await at(`/${CODE}/http/a.com:8080/movie/u/p/1.mp4`, { headers: { ...fromApp.headers, range: 'bytes=0-3' } });
    expect(spy.mock.calls[0][0]).toBe('http://a.com:8080/movie/u/p/1.mp4');
    expect(new Headers(spy.mock.calls[0][1]?.headers).get('range')).toBe('bytes=0-3');
    expect(res.headers.get('access-control-allow-origin')).toBe('https://app.plumcast.mrvoje.com');
    expect(res.headers.get('cross-origin-resource-policy')).toBe('cross-origin');
    expect(res.headers.get('content-range')).toBe('bytes 0-3/10');
    expect(res.headers.get('set-cookie')).toBeNull();
    expect(await res.text()).toBe('data');
  });

  it('follows a redirect to a bare IP by its sslip.io name and rewrites the playlist against the IP', async () => {
    const spy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response(null, { status: 302, headers: { location: 'http://203.0.113.7:8000/live/u/p/1.m3u8' } }))
      .mockResolvedValueOnce(new Response('#EXTM3U\n#EXT-X-TARGETDURATION:10\n#EXTINF:10,\n/hls/1.ts', { headers: { 'content-type': 'application/vnd.apple.mpegurl' } }));
    const res = await at(`/${CODE}/http/a.com/live/u/p/1.m3u8`, fromApp);
    expect(spy.mock.calls[1][0]).toBe('http://203-0-113-7.sslip.io:8000/live/u/p/1.m3u8');
    expect((await res.text()).split('\n')[3]).toBe(`${SELF}/${CODE}/http/203.0.113.7:8000/hls/1.ts`);
  });

  it('refuses a redirect into a private network', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response(null, { status: 302, headers: { location: 'http://192.168.1.1/admin' } }));
    expect((await at(`/${CODE}/http/a.com/x`, fromApp)).status).toBe(403);
  });

  it('does not wait for the end of an endless stream behind a .m3u8 link', async () => {
    let sent = 0;
    const endless = new ReadableStream<Uint8Array>({
      pull(c) {
        sent++;
        c.enqueue(new Uint8Array(400_000));
      },
    });
    const res = new Response(endless, { headers: { 'content-type': 'video/mp2t' } });
    Object.defineProperty(res, 'url', { value: 'http://a.com/live/u/p/1.m3u8' });
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(res);
    const out = await at(`/${CODE}/http/a.com/live/u/p/1.m3u8`, fromApp);
    const reader = out.body!.getReader();
    let got = 0;
    while (got < 2_000_000) got += (await reader.read()).value!.byteLength;
    await reader.cancel();
    expect(sent).toBeGreaterThan(3);
  });

  it('passes an M3U channel list through unchanged', async () => {
    const list = '#EXTM3U\n#EXTINF:-1,Channel\nhttp://a.com/1.ts';
    upstream(list, { 'content-type': 'audio/x-mpegurl' }, 'http://a.com/get.php');
    expect(await (await at(`/${CODE}/http/a.com/get.php?type=m3u`, fromApp)).text()).toBe(list);
  });
});
