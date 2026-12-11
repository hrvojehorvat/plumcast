import Hls from 'hls.js';
import mpegts from 'mpegts.js';
import type Mpegts from 'mpegts.js';
import { useEffect, useRef } from 'react';
import { View } from 'react-native';
import { webPlayerFor } from '../core/streams';
import { routeUrl } from '../data/net';
import { useLatest } from '../ui/useQuery';
import type { VideoProps } from './types';
import { useVideoOnScreen } from './videoActivity';
import { registerPlayerVideo } from './fullscreen';
import { pacedLoader } from './pacedLoader';
import { programmeSeconds, type Hole } from '../core/tsRepair';
import { appleHls } from '../data/appleHls';
import { fileBuffer } from '../core/buffer';
import { DEFAULT_AHEAD_S } from '../core/replayPacing';

// mpegts.js logs every parser hiccup with console.error, which the dev overlay pops up on
// screen. Our own error handler below reports what matters (console.warn), so keep it quiet.
/** mpegts.js: drop watched video older than 2-3 minutes (the browser refuses new video once its buffer is full). */
const CLEANUP = { autoCleanupSourceBuffer: true, autoCleanupMaxBackwardDuration: 3 * 60, autoCleanupMinBackwardDuration: 2 * 60 };
/** hls.js: keep 30 s of watched video for small rewinds, drop the rest. */
const HLS_BACK_BUFFER_S = 30;
/** hls.js, replays: load this far ahead. Their pieces are ~1 min (~40 MB in HD), so the next one loads while one plays. */
const HLS_FILE_AHEAD_S = 90;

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
/** After iOS's own player closes: how long a pause Plumcast didn't ask for is undone (see the effect below). */
const FULLSCREEN_EXIT_WATCH_MS = 6000;

export function Video({ url, muted, fullscreenTarget, live = true, paused, style, onPlaying, onBuffering, onError, onProgress, onEnd, startAt, seek, onDuration, onSize, liveBuffer, lengthSeconds, buffer, streamKey }: VideoProps) {
  const ref = useRef<HTMLVideoElement>(null);
  const callbacks = useLatest({ onPlaying, onBuffering, onError, onProgress, onEnd, onDuration, onSize });
  const pausedRef = useLatest(paused);
  const startRef = useLatest(startAt);
  const lengthRef = useLatest(lengthSeconds);
  const bufferRef = useLatest(buffer);
  const mutedRef = useLatest(muted);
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
    // Holes the replay repair closed in this stream: the position reported is the programme's, holes included.
    const holes: Hole[] = [];

    const kind = webPlayerFor(url);
    if (kind === 'mpegts' && mpegts.isSupported()) {
      // Replays are read as one continuous stream too: timeshift links ignore byte ranges, so
      // mpegts.js's chunked loading would get misaligned data. Seeking builds a new link instead.
      const player = mpegts.createPlayer(
        { type: 'mpegts', isLive: true, url: src },
        // Live keeps an input reserve and plays on through short hiccups instead of chasing the live edge (that
        // froze the picture at every gap). Both clean up watched video so long viewing can't fill the browser's buffer.
        live
          ? { enableStashBuffer: true, stashInitialSize: 384 * 1024, liveBufferLatencyChasing: false, lazyLoad: false, ...CLEANUP }
          : { lazyLoad: false, liveBufferLatencyChasing: false, ...CLEANUP, customLoader: pacedLoader(el, bufferRef.current ? fileBuffer(bufferRef.current).aheadMs / 1000 : DEFAULT_AHEAD_S, lengthRef.current ?? null, (hole) => holes.push(hole)) as unknown as Mpegts.CustomLoaderConstructor },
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
    } else if (kind === 'hls' && Hls.isSupported() && (live || !appleHls())) {
      // (Replays in Apple's browsers skip hls.js: Apple's own player below plays them; src/data/appleHls.web.ts.)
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
              backBufferLength: HLS_BACK_BUFFER_S,
              liveSyncDuration: delay.targetOffsetMs / 1000,
              liveMaxLatencyDuration: delay.maxOffsetMs / 1000,
              maxLiveSyncPlaybackRate: 1.03,
              maxBufferLength: delay.aheadMs / 1000,
              fragLoadPolicy: { default: { maxTimeToFirstByteMs: 10_000, maxLoadTimeMs: 20_000, timeoutRetry: retry, errorRetry: retry } },
              playlistLoadPolicy: { default: { maxTimeToFirstByteMs: 10_000, maxLoadTimeMs: 20_000, timeoutRetry: retry, errorRetry: retry } },
            }
          : { lowLatencyMode: false, ignorePlaylistParsingErrors: true, backBufferLength: HLS_BACK_BUFFER_S, ...(live ? {} : { maxBufferLength: HLS_FILE_AHEAD_S }) },
      );
      // A decoding hiccup (a broken piece, an audio switch) is repaired in place, twice, before the stream
      // counts as failed; network errors already had their retries and go to the reconnect.
      let mediaRecoveries = 0;
      hls.on(Hls.Events.ERROR, (_e, data) => {
        if (!data.fatal) return;
        if (data.type === Hls.ErrorTypes.MEDIA_ERROR && mediaRecoveries < 2) {
          mediaRecoveries++;
          console.warn('[player] media error, recovering:', data.details);
          if (mediaRecoveries === 2) hls.swapAudioCodec();
          hls.recoverMediaError();
          return;
        }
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

    // Autoplay with sound needs a recent key press or click; fall back to muted. A <video> kept for the next stream
    // (streamKey) may play with sound again: Safari allows it on an element once started from a tap.
    el.muted = !!mutedRef.current;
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
    const onTime = () => callbacks.current.onProgress?.(programmeSeconds(el.currentTime, holes));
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
  }, [url, streamKey, live, callbacks, pausedRef, startRef, lengthRef, bufferRef, mutedRef, liveBuffer]);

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

  // iPhone: the picture can go into iOS's own player (players register for the Full screen button). Closing it (✕ /
  // Done) pauses the video, and on the user's iPhone it stopped again a moment after playing on (Plumcast still showed
  // Pause): for a few seconds after closing, a pause Plumcast didn't ask for is undone, and a picture that stands still
  // is moved to the same spot and played (restarts a frozen picture). Paused in Plumcast: left alone.
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const unregister = fullscreenTarget ? registerPlayerVideo(el) : undefined;
    let until = 0;
    let lastTime = -1;
    let watch: ReturnType<typeof setInterval> | undefined;
    const wanted = () => !pausedRef.current && !el.ended && Date.now() < until;
    const playOn = () => {
      if (wanted() && el.paused) void el.play().catch(() => undefined);
    };
    const check = () => {
      if (!wanted()) {
        clearInterval(watch);
        return;
      }
      if (el.paused) playOn();
      else if (el.currentTime === lastTime && el.readyState >= 2) {
        const at = el.currentTime;
        el.currentTime = at;
        void el.play().catch(() => undefined);
      }
      lastTime = el.currentTime;
    };
    const onEnd = () => {
      until = Date.now() + FULLSCREEN_EXIT_WATCH_MS;
      lastTime = -1;
      playOn();
      clearInterval(watch);
      watch = setInterval(check, 1000);
    };
    el.addEventListener('webkitendfullscreen', onEnd);
    el.addEventListener('pause', playOn);
    return () => {
      clearInterval(watch);
      el.removeEventListener('webkitendfullscreen', onEnd);
      el.removeEventListener('pause', playOn);
      unregister?.();
    };
  }, [fullscreenTarget, pausedRef]);

  return (
    <View style={[{ backgroundColor: '#000', overflow: 'hidden' }, style]}>
      <video ref={ref} playsInline style={{ width: '100%', height: '100%', objectFit: 'contain', backgroundColor: '#000' }} />
    </View>
  );
}
