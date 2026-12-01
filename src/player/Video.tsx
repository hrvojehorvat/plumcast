import { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import RNVideo, { BufferingStrategyType, type BufferConfig, type VideoRef } from 'react-native-video';
import { fileBuffer, HEAD_START_MS, type BufferLevel } from '../core/buffer';
import type { LiveBuffer } from '../core/liveDelay';
import { EMPTY_STATS, type PlaybackStats } from '../core/playbackStats';
import { usePrefs } from '../data/prefs';
import { Stats } from './Stats';
import type { VideoProps } from './types';
import { useVideoOnScreen } from './videoActivity';

/**
 * Files (movies, episodes, replays) load ahead as far as their buffer level says (src/core/buffer.ts; the
 * player decides it, src/player/useBufferLevel.ts), and only as far as memory allows: the DependingOnMemory
 * strategy stops early when the heap gets low (20 % kept free); plugins/withLargeHeap.js asks for a bigger
 * one. min = max, so the time decides, not Media3's byte target. Live streams keep react-native-video's
 * defaults (live edge).
 */
function fileBufferConfig(level: BufferLevel, headStart: boolean): BufferConfig {
  const b = fileBuffer(level);
  return {
    minBufferMs: b.aheadMs,
    maxBufferMs: b.aheadMs,
    bufferForPlaybackMs: headStart ? HEAD_START_MS : b.startMs,
    bufferForPlaybackAfterRebufferMs: b.afterStallMs,
    minBufferMemoryReservePercent: 0.2,
  };
}

/**
 * Live with a delay (HLS): start that far behind live and keep it, drifting by playing 3 % slower or faster
 * rather than jumping. The reserve is everything between the picture and the live edge. A piece that fails
 * to load is retried (source.minLoadRetryCount) while the reserve plays, so a short cut never shows.
 */
function liveBufferConfig(b: LiveBuffer): BufferConfig {
  return {
    minBufferMs: b.aheadMs,
    maxBufferMs: b.aheadMs,
    bufferForPlaybackMs: 2_500,
    bufferForPlaybackAfterRebufferMs: 5_000,
    live: { targetOffsetMs: b.targetOffsetMs, minOffsetMs: b.minOffsetMs, maxOffsetMs: b.maxOffsetMs, minPlaybackSpeed: 0.97, maxPlaybackSpeed: 1.03 },
  };
}

/** Media3's first speed reports are its built-in guess, not a measurement: ignored for this long. */
const BANDWIDTH_SETTLE_MS = 5_000;

/** Android / Fire TV playback through Media3 (ExoPlayer): HLS, MPEG-TS, MP4, MKV. */
export function Video({ url, live = true, muted, paused, style, onPlaying, onBuffering, onError, onProgress, onEnd, startAt, seek, onDuration, onBandwidth, onSize, buffer, headStart, averageBps, liveBuffer, liveDrops, liveAccount }: VideoProps) {
  const ref = useRef<VideoRef>(null);
  const prefs = usePrefs();
  const { movieBuffer } = prefs;
  // Live stats belong to the live delay, movie stats to the movie buffer (Settings → Playback).
  const playbackStats = live ? prefs.liveStats && !!liveBuffer : prefs.playbackStats;
  // For the stats: whether Auto chose this stream's level or Settings fixed it (as when the stream started).
  const [bufferMode] = useState(() => (movieBuffer === 'auto' ? 'auto' : 'fixed'));
  // Read once per stream: a new buffer would restart the player mid-video.
  const [bufferConfig] = useState(() => (live ? (liveBuffer ? liveBufferConfig(liveBuffer) : undefined) : fileBufferConfig(buffer ?? 'small', headStart ?? false)));
  const [loadRetries] = useState(() => (live && liveBuffer ? liveBuffer.loadRetries : undefined));
  const [stats, setStats] = useState<PlaybackStats>(EMPTY_STATS);
  const started = useRef(false);
  const [mountedAt] = useState(() => Date.now());
  useVideoOnScreen();
  useEffect(() => {
    if (seek && Number.isFinite(seek.seconds)) ref.current?.seek(Math.max(0, seek.seconds));
  }, [seek]);
  // A new stream starts with fresh stats: the players key <Video> by its URL, so it mounts anew.
  const note = (patch: Partial<PlaybackStats>) => {
    if (playbackStats) setStats((s) => ({ ...s, ...patch }));
  };
  return (
    <View style={[styles.root, style]}>
      <RNVideo
        ref={ref}
        key={url}
        source={{
          uri: url,
          startPosition: startAt && startAt > 0 ? Math.round(startAt * 1000) : undefined,
          bufferConfig,
          minLoadRetryCount: loadRetries,
        }}
        bufferingStrategy={live ? undefined : BufferingStrategyType.DEPENDING_ON_MEMORY}
        style={StyleSheet.absoluteFill}
        resizeMode="contain"
        muted={muted}
        paused={paused}
        progressUpdateInterval={500}
        reportBandwidth
        onLoad={(e) => {
          const track = e.videoTracks.find((v) => v.selected) ?? e.videoTracks[0];
          const width = e.naturalSize.width || track?.width || 0;
          const height = e.naturalSize.height || track?.height || 0;
          note({ width, height, codec: track?.codecs ?? '', streamBps: track?.bitrate ?? 0 });
          onSize?.(width, height);
          if (e.duration > 0) onDuration?.(e.duration);
        }}
        onBandwidthUpdate={(e) => {
          note({ networkBps: e.bitrate });
          // Each report carries the picture playing now: HLS may have switched quality since onLoad.
          if (e.width && e.height) onSize?.(e.width, e.height);
          if (Date.now() - mountedAt >= BANDWIDTH_SETTLE_MS) onBandwidth?.(e.bitrate);
        }}
        onProgress={
          onProgress || playbackStats
            ? (e) => {
                note({ bufferedS: e.playableDuration - e.currentTime });
                onProgress?.(e.currentTime);
              }
            : undefined
        }
        onEnd={onEnd}
        focusable={false}
        disableFocus
        onReadyForDisplay={() => {
          started.current = true;
          onPlaying?.();
        }}
        onBuffer={(e) => {
          if (e.isBuffering && started.current) setStats((s) => (playbackStats ? { ...s, stalls: s.stalls + 1 } : s));
          onBuffering?.(e.isBuffering);
        }}
        onError={(e) => onError?.(e.error.errorString ?? e.error.localizedDescription ?? 'Playback error')}
      />
      {playbackStats ? (
        <Stats
          stats={stats}
          level={live ? null : `${buffer ?? 'small'}, ${bufferMode}`}
          averageBps={live ? null : (averageBps ?? null)}
          live={live && liveBuffer ? { targetS: liveBuffer.targetOffsetMs / 1000, drops: liveDrops ?? 0, account: liveAccount ?? null } : null}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { backgroundColor: '#000' },
});
