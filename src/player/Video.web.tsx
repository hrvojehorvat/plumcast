import Hls from 'hls.js';
import mpegts from 'mpegts.js';
import { useEffect, useRef } from 'react';
import { View } from 'react-native';
import { webPlayerFor } from '../core/streams';
import { routeUrl } from '../data/net';
import { useLatest } from '../ui/useQuery';
import type { VideoProps } from './types';
import { useVideoOnScreen } from './videoActivity';

// mpegts.js logs every parser hiccup with console.error, which the dev overlay pops up on
// screen. Our own error handler below reports what matters (console.warn), so keep it quiet.
mpegts.LoggingControl.applyConfig({
  enableAll: false,
  enableDebug: false,
  enableVerbose: false,
  enableInfo: false,
  enableWarn: false,
  enableError: false,
});

/**
 * Browser playback (dev testing). MPEG-TS goes through mpegts.js, HLS through hls.js (or
 * natively in Safari); both feed a plain <video> via Media Source Extensions.
 */
export function Video({ url, muted, live = true, paused, style, onPlaying, onBuffering, onError, onProgress, onEnd, startAt, seek, onDuration, onSize, liveBuffer }: VideoProps) {
  const ref = useRef<HTMLVideoElement>(null);
  const callbacks = useLatest({ onPlaying, onBuffering, onError, onProgress, onEnd, onDuration, onSize });
  const pausedRef = useLatest(paused);
  const startRef = useLatest(startAt);
  useVideoOnScreen();

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const src = routeUrl(url);
    const fail = (message: string) => {
      console.warn('[player]', message.replace(/https?:\/\/\S+/g, '(link)'));
      callbacks.current.onError?.(message);
    };
    let destroy = () => undefined as void;

    const kind = webPlayerFor(url);
    if (kind === 'mpegts' && mpegts.isSupported()) {
      // Replays are read as one continuous stream too: timeshift links ignore byte ranges, so
      // mpegts.js's chunked loading would get misaligned data. Seeking builds a new link instead.
      const player = mpegts.createPlayer(
        { type: 'mpegts', isLive: true, url: src },
        live ? { enableStashBuffer: false, liveBufferLatencyChasing: true, lazyLoad: false } : { lazyLoad: false, liveBufferLatencyChasing: false },
      );
      player.on(mpegts.Events.ERROR, (type: string, detail: string) => fail(`${type}: ${detail}`));
      // A live stream has no end: the server closing it (another device took the account's one
      // connection) is a drop. mpegts.js reports it only as "loading complete".
      if (live) {
        player.on(mpegts.Events.LOADING_COMPLETE, () => {
          console.warn('[player] live stream ended by the server');
          callbacks.current.onEnd?.();
        });
      }
      player.attachMediaElement(el);
      player.load();
      destroy = () => {
        player.pause();
        player.unload();
        player.detachMediaElement();
        player.destroy();
      };
    } else if (kind === 'hls' && Hls.isSupported()) {
      // Live with a delay: start that far behind live, load up to the edge, and keep retrying a failed piece
      // while the reserve plays (src/core/liveDelay.ts).
      const delay = live && liveBuffer ? liveBuffer : null;
      const retry = { maxNumRetry: delay?.loadRetries ?? 4, retryDelayMs: 1000, maxRetryDelayMs: 5000 };
      // Xtream servers give each piece a new link on every playlist reload (a token in the path); hls.js
      // takes that for a broken playlist and stops. The piece numbers stay right, so carry on.
      const hls = new Hls(
        delay
          ? {
              lowLatencyMode: false,
              ignorePlaylistParsingErrors: true,
              liveSyncDuration: delay.targetOffsetMs / 1000,
              liveMaxLatencyDuration: delay.maxOffsetMs / 1000,
              maxLiveSyncPlaybackRate: 1.03,
              maxBufferLength: delay.aheadMs / 1000,
              fragLoadPolicy: { default: { maxTimeToFirstByteMs: 10_000, maxLoadTimeMs: 20_000, timeoutRetry: retry, errorRetry: retry } },
              playlistLoadPolicy: { default: { maxTimeToFirstByteMs: 10_000, maxLoadTimeMs: 20_000, timeoutRetry: retry, errorRetry: retry } },
            }
          : { lowLatencyMode: false, ignorePlaylistParsingErrors: true },
      );
      hls.on(Hls.Events.ERROR, (_e, data) => {
        if (!data.fatal) return;
        // The reason (e.g. "no EXTM3U delimiter") and what the server sent: the error alone says too little.
        const xhr = data.networkDetails instanceof XMLHttpRequest ? data.networkDetails : null;
        const body = xhr && typeof xhr.responseText === 'string' ? xhr.responseText.slice(0, 200) : '';
        fail(`${data.type}: ${data.details} ${data.reason ?? data.error?.message ?? ''} ${body ? `body: ${JSON.stringify(body)}` : ''}`);
      });
      hls.loadSource(src);
      hls.attachMedia(el);
      destroy = () => hls.destroy();
    } else {
      el.src = src;
      destroy = () => {
        el.removeAttribute('src');
        el.load();
      };
    }

    // Autoplay with sound needs a recent key press or click; fall back to muted.
    const play = () =>
      el.play().catch(() => {
        el.muted = true;
        return el.play().catch(() => undefined);
      });
    if (!pausedRef.current) void play();

    const onPlayingEvt = () => {
      callbacks.current.onBuffering?.(false);
      callbacks.current.onPlaying?.();
    };
    const onWaiting = () => callbacks.current.onBuffering?.(true);
    const onMediaError = () => fail(el.error?.message || `Media error ${el.error?.code ?? ''}`);
    const onTime = () => callbacks.current.onProgress?.(el.currentTime);
    const onEnded = () => callbacks.current.onEnd?.();
    const onMeta = () => {
      if (Number.isFinite(el.duration) && el.duration > 0) callbacks.current.onDuration?.(el.duration);
      const start = startRef.current;
      if (start && start > 0 && !live) el.currentTime = start;
    };
    // The picture's size, again whenever it changes (hls.js switching quality).
    const onResize = () => {
      if (el.videoWidth && el.videoHeight) callbacks.current.onSize?.(el.videoWidth, el.videoHeight);
    };
    el.addEventListener('loadedmetadata', onMeta);
    el.addEventListener('resize', onResize);
    el.addEventListener('playing', onPlayingEvt);
    el.addEventListener('waiting', onWaiting);
    el.addEventListener('error', onMediaError);
    el.addEventListener('timeupdate', onTime);
    el.addEventListener('ended', onEnded);
    return () => {
      el.removeEventListener('playing', onPlayingEvt);
      el.removeEventListener('waiting', onWaiting);
      el.removeEventListener('error', onMediaError);
      el.removeEventListener('timeupdate', onTime);
      el.removeEventListener('ended', onEnded);
      el.removeEventListener('loadedmetadata', onMeta);
      el.removeEventListener('resize', onResize);
      destroy();
    };
  }, [url, live, callbacks, pausedRef, startRef, liveBuffer]);

  useEffect(() => {
    const el = ref.current;
    if (el && seek && Number.isFinite(seek.seconds)) el.currentTime = Math.max(0, seek.seconds);
  }, [seek]);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (paused) el.pause();
    else if (el.paused && el.currentSrc) void el.play().catch(() => undefined);
  }, [paused]);

  useEffect(() => {
    if (ref.current) ref.current.muted = !!muted;
  }, [muted]);

  return (
    <View style={[{ backgroundColor: '#000', overflow: 'hidden' }, style]}>
      <video ref={ref} playsInline style={{ width: '100%', height: '100%', objectFit: 'contain', backgroundColor: '#000' }} />
    </View>
  );
}
