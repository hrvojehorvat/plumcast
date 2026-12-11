import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Image, Platform, Pressable, StyleSheet, View } from 'react-native';
import { useLockSpatialNavigation } from 'react-tv-space-navigation';
import { formatDay } from '../core/format';
import { nextReplay, replayReachedEnd, replaySkipped, replayState, replayStreamStart, REPLAY_REWIND_MS } from '../core/catchup';
import { isHlsUrl } from '../core/streams';
import { findReplay, useArchive } from '../data/catchup';
import { useNow, useNowNext } from '../data/epg';
import { usePlaylists } from '../data/store';
import { recordSpeed } from '../data/netSpeed';
import { usePrefs } from '../data/prefs';
import { useI18n } from '../ui/i18n';
import { Text } from '../ui/Text';
import { colors } from '../ui/tokens';
import { useLatest, useQuery } from '../ui/useQuery';
import { useTimeFormat } from '../ui/useTimeFormat';
import type { ButtonRect } from './barNav';
import type { PlayerKey } from './keys';
import { ActionBar, ErrorCard, QualityBadge, fullscreenActions, moveHighlight, moveVertical, playerStyles as styles, sleepAction, splitHighlight, statsActions, useQuality, type Action } from './parts';
import { clampSeek, seekStep } from './seek';
import { livePlayer, type LiveSession, type Replay } from './store';
import { useTrackChoice } from './trackChoice';
import { usePlayerKeys } from './usePlayerKeys';
import { useSleepTimer } from './sleep';
import { createStallWatch } from '../core/stallWatch';
import { isStuck } from '../core/liveReconnect';
import { useBufferLevel } from './useBufferLevel';
import { Video } from './Video';
import { routeUrl } from '../data/net';

const INFO_MS = 6000;
const SEEK_COMMIT_MS = 1100;
/** Quiet retries before the error shows: providers often drop the first link after a seek. */
const RETRIES = 2;
const RETRY_MS = 1500;
const TEN_MIN = 10 * 60_000;
const STUCK_CHECK_MS = 2000;
/** Apple's player (HLS replays) waits out a stall by itself: only a much longer standstill counts as stuck. */
const APPLE_STUCK_MS = 30_000;
/** A skip at the same spot as the last one (within this) means that piece can't be had: then it plays on. */
const SAME_SKIP_MS = 15_000;
/** Progress reports still at the skipped spot are ignored this long while the rewind lands. */
const REWIND_WAIT_MS = 10_000;

interface Playback {
  url: string | null;
  attempt: number;
  /** Failed attempts on this link so far. */
  retries: number;
  playing: boolean;
  buffering: boolean;
  failed: boolean;
  ended: boolean;
  /** First reported position of this stream, and the latest one (seconds). */
  base: number | null;
  seconds: number;
}
const fresh = (url: string | null): Playback => ({ url, attempt: 0, retries: 0, playing: false, buffering: false, failed: false, ended: false, base: null, seconds: 0 });

/**
 * Replays a programme from the archive. A seek starts a new stream at the new time (providers
 * serve replays as streams from a start minute), so ◀/▶ collect a target first and jump once.
 */
export function ReplayPlayer({ session, replay }: { session: LiveSession; replay: Replay }) {
  const { t, lang } = useI18n();
  const sleep = useSleepTimer();
  const { playbackStats } = usePrefs();
  const time = useTimeFormat();
  const now = useNow(15_000);
  const { list } = usePlaylists();
  const playlist = list.find((p) => p.id === session.playlistId) ?? null;
  const channel = session.current;
  const { programme, from } = replay;
  // Replays don't say their bitrate: Auto starts low (decided once per programme; a jump keeps it).
  const replayKey = `${channel.id}|${programme.start}`;
  const { level: buffer, stepUp } = useBufferLevel(replayKey, session.playlistId, null);
  // Auto: a stall can move the buffer up a level (src/core/stallWatch.ts). A jump here is a new stream, so
  // its loading never counts (only stalls after the picture started do).
  const [stallWatch, setStallWatch] = useState(() => ({ key: replayKey, watch: createStallWatch() }));
  if (stallWatch.key !== replayKey) setStallWatch({ key: replayKey, watch: createStallWatch() });
  const watch = stallWatch.watch;
  const { lock, unlock } = useLockSpatialNavigation();

  // Which copy of the channel has the recording is checked before playing; the one that worked
  // is asked first again after a seek. "Try again" checks anew (round).
  const [round, setRound] = useState(0);
  const preferred = useRef<string | null>(null);
  const key = playlist ? `${playlist.id}|${playlist.syncedAt ?? 0}|${channel.id}|${from}|${programme.end}|${round}` : null;
  const found = useQuery(key, async () => {
    const result = await findReplay(playlist!, channel, from, programme.end, preferred.current);
    if (result.url) preferred.current = result.source.id;
    return result;
  });
  const url = found === undefined ? undefined : found.url;
  const tracks = useTrackChoice(url ?? '');
  const source = found?.url ? found.source : null;
  const missing = found?.url === null && found.reason === 'missing';

  const [playback, setPlayback] = useState<Playback>(() => fresh(null));
  const status = playback.url === url ? playback : fresh(url ?? null);
  const update = (patch: Partial<Playback> | ((p: Playback) => Partial<Playback>)) =>
    setPlayback((p) => {
      const base = p.url === url ? p : fresh(url ?? null);
      return { ...base, ...(typeof patch === 'function' ? patch(base) : patch) };
    });
  const failed = url === null || status.failed;
  const [paused, setPaused] = useState(false);

  // The stream plays from the start of its link's minute (Xtream), not from `from`.
  const xtream = !!source && !source.url;
  const streamFrom = replayStreamStart(from, xtream);
  // A new link carries on a little before the spot it lost. Xtream links already start at the whole minute (at or
  // before the spot), so taking seconds off there would only replay a whole extra minute now and then.
  const reopenRewindMs = xtream ? 0 : REPLAY_REWIND_MS;
  const position = streamFrom + (status.base === null ? 0 : Math.max(0, status.seconds - status.base) * 1000);
  // The furthest position played since this stream started at `from`. Where the stream stopped is decided by
  // this: a player can report 0 (or jump back) as a stream ends, and the end then looked like an early drop,
  // which replayed the programme from its start.
  const reached = useRef({ from, at: from });
  const furthest = () => (reached.current.from === from ? Math.max(reached.current.at, position) : position);
  // What follows this programme on the channel: catch-up plays on like TV (src/core/catchup.ts nextReplay).
  const archive = useArchive(playlist, channel);
  const onNow = useNowNext(playlist, channel.id)?.now ?? null;
  const [target, setTarget] = useState<number | null>(null);
  const presses = useRef(0);
  const barRects = useRef<(ButtonRect | undefined)[]>([]);
  const seekTimer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const [overlay, setOverlay] = useState(true);
  const [activity, setActivity] = useState(0);
  const [highlight, setHighlight] = useState(-1);
  const showOverlay = () => {
    setOverlay(true);
    setActivity((n) => n + 1);
  };
  // The panel stays while paused, seeking, ended or failed.
  const keepOverlay = paused || target !== null || status.ended || failed;
  useEffect(() => {
    if (!overlay || keepOverlay) return;
    const id = setTimeout(() => {
      setOverlay(false);
      setHighlight(-1);
    }, INFO_MS);
    return () => clearTimeout(id);
  }, [overlay, activity, keepOverlay]);

  useEffect(() => {
    lock();
    return () => unlock();
  }, [lock, unlock]);
  useEffect(() => () => clearTimeout(seekTimer.current), []);

  const jump = (to: number) => {
    clearTimeout(seekTimer.current);
    presses.current = 0;
    setTarget(null);
    setPaused(false);
    setHighlight(-1);
    const at = clampSeek(to, programme, Date.now());
    if (at !== from) livePlayer.seek(at);
    else update({ attempt: status.attempt + 1, retries: 0, ended: false, failed: false, base: null, seconds: 0 });
  };

  /** ◀/▶: move the target, then jump once the keys rest. */
  const nudge = (direction: 1 | -1) => {
    showOverlay();
    const step = seekStep(presses.current++);
    const next = clampSeek((target ?? position) + direction * step, programme, Date.now());
    setTarget(next);
    clearTimeout(seekTimer.current);
    seekTimer.current = setTimeout(() => jump(next), SEEK_COMMIT_MS);
  };

  const togglePause = () => {
    if (status.ended) jump(programme.start);
    else setPaused((p) => !p);
    showOverlay();
  };

  const onError = () => {
    // Dropped after playing a while: carry on from a little before here (a new link) instead of the old start.
    const reachedAt = furthest();
    if (status.playing && clampSeek(reachedAt, programme, Date.now()) - from >= 60_000) {
      livePlayer.seek(clampSeek(reachedAt - reopenRewindMs, programme, Date.now()));
      return;
    }
    if (status.retries < RETRIES) {
      const retries = status.retries + 1;
      update({ playing: false, retries });
      setTimeout(() => update((p) => ({ attempt: p.attempt + 1, base: null, seconds: 0 })), RETRY_MS * retries);
    } else {
      update({ playing: false, failed: true });
      showOverlay();
    }
  };

  // Browser: a stream that stops sending without ending or failing (the provider or the proxy keeping the connection
  // open) held the picture for good. Like live (src/core/liveReconnect.ts): a picture standing still for STUCK_MS is a
  // drop, and a drop after the first minute carries on from there with a new link. Not on Android: Media3 waits after
  // a stall until the buffer level's reserve is loaded (up to 60 s, src/core/buffer.ts), which would look stuck.
  const moved = useRef({ at: 0, seconds: -1, seen: false });
  const onErrorRef = useLatest(onError);
  // Apple's player (HLS replays) waits out a stall by itself, so there only after APPLE_STUCK_MS.
  const watchStuck = Platform.OS === 'web' && !!url && !paused && !status.ended && !failed;
  const stuckMs = url && isHlsUrl(url) ? APPLE_STUCK_MS : undefined;
  useEffect(() => {
    if (!watchStuck) return;
    moved.current = { at: Date.now(), seconds: -1, seen: false };
    const id = setInterval(() => {
      if (!isStuck(Date.now(), moved.current.at, moved.current.seen, stuckMs)) return;
      moved.current = { at: Date.now(), seconds: -1, seen: false };
      onErrorRef.current();
    }, STUCK_CHECK_MS);
    return () => clearInterval(id);
  }, [watchStuck, stuckMs, url, status.attempt, onErrorRef]);

  // The end: on to the next programme like TV, or live once the replay caught up with now. Once per stream:
  // the end can show in the position and then be reported too.
  // The player skipping ahead by itself (Apple's player giving up on a replay piece): back to just before the spot.
  // Apple's player (HLS replays) seeks back within the same stream; others open a new link there.
  const [rewind, setRewind] = useState<{ seconds: number } | null>(null);
  const tick = useRef<{ stream: string; seconds: number; wall: number } | null>(null);
  const rewinding = useRef<{ stream: string; to: number; until: number } | null>(null);
  const lastSkip = useRef<number | null>(null);
  /** True when the report was a skip (handled here); the report is then not counted as playback. */
  const handleSkip = (seconds: number): boolean => {
    const stream = `${url}#${status.attempt}`;
    const wall = Date.now();
    const pending = rewinding.current;
    if (pending && pending.stream === stream) {
      if (seconds > pending.to + 2 && wall < pending.until) return true;
      rewinding.current = null;
    }
    const prev = tick.current;
    tick.current = { stream, seconds, wall };
    if (!prev || prev.stream !== stream || status.base === null || !replaySkipped(prev.seconds, prev.wall, seconds, wall)) return false;
    const lostAt = streamFrom + Math.max(0, prev.seconds - status.base) * 1000;
    if (lastSkip.current !== null && Math.abs(lostAt - lastSkip.current) <= SAME_SKIP_MS) return false;
    lastSkip.current = lostAt;
    tick.current = prev;
    console.warn(`[player] replay skipped ${Math.round(seconds - prev.seconds)} s by itself, rewinding`);
    if (Platform.OS === 'web' && url && isHlsUrl(url)) {
      const to = Math.max(status.base, prev.seconds - REPLAY_REWIND_MS / 1000);
      rewinding.current = { stream, to, until: wall + REWIND_WAIT_MS };
      setRewind({ seconds: to });
    } else livePlayer.seek(clampSeek(lostAt - reopenRewindMs, programme, wall));
    return true;
  };

  const finished = useRef<string | null>(null);
  const finish = () => {
    const stream = `${url}#${status.attempt}`;
    if (finished.current === stream) return;
    finished.current = stream;
    const now = Date.now();
    const next = nextReplay(channel, programme, archive ?? [], onNow, now);
    if (next) {
      livePlayer.openReplay(session.playlistId, session.list, channel, next);
      return;
    }
    if (programme.end > now) {
      livePlayer.goLive();
      return;
    }
    update({ ended: true, playing: false });
    showOverlay();
  };

  const actions: Action[] = [
    { key: 'pause', icon: paused || status.ended ? 'play' : 'pause', label: t(paused || status.ended ? 'player.play' : 'player.pause'), run: togglePause },
    { key: 'back', icon: 'rewind', label: t('player.back10'), run: () => jump(position - TEN_MIN) },
    { key: 'fwd', icon: 'forward', label: t('player.forward10'), run: () => jump(position + TEN_MIN) },
    { key: 'start', icon: 'catchup', label: t('player.restart'), run: () => jump(programme.start) },
    { key: 'live', icon: 'live', label: t('player.goLive'), run: livePlayer.goLive },
    ...tracks.actions,
    sleepAction(sleep, t),
    ...statsActions(playbackStats, t),
    ...fullscreenActions(t),
    { key: 'close', icon: 'close', label: t('player.close'), run: livePlayer.close },
  ];

  // Ended or failed: a card with its own buttons, first in the remote's ◀/▶ row.
  const close: Action = { key: 'close', icon: 'close', label: t('player.close'), run: livePlayer.close };
  const card: Action[] = status.ended
    ? [{ key: 'again', icon: 'catchup', label: t('player.watchAgain'), run: () => jump(programme.start) }, close]
    : failed
      ? [
          {
            key: 'retry',
            icon: 'catchup',
            label: t('player.tryAgain'),
            run: () => {
              setRound((r) => r + 1);
              jump(position);
            },
          },
          close,
        ]
      : [];
  const cardCount = status.ended || failed ? 2 : 0;
  const row = [...card, ...actions];
  const hl = splitHighlight(highlight, cardCount);
  const inRow = cardCount > 0 || (overlay && highlight !== -1);
  // No button highlighted: the remote is on the progress line (◀▶ seek), shown with a focus frame
  // (not on phones: no remote there).
  const onTimeline = overlay && !inRow && (Platform.isTV || Platform.OS === 'web');

  const onKey = (k: PlayerKey) => {
    switch (k) {
      case 'back':
        if (!cardCount && overlay && highlight !== -1) setHighlight(-1);
        else livePlayer.close();
        break;
      case 'left':
      case 'right':
        if (inRow) {
          showOverlay();
          setHighlight(moveHighlight(hl.effective, k, row.length));
        } else nudge(k === 'right' ? 1 : -1);
        break;
      case 'up':
      case 'down':
        showOverlay();
        setHighlight(moveVertical(highlight, cardCount, barRects.current.slice(0, actions.length), k));
        break;
      case 'select':
        if (inRow) {
          row[hl.effective]?.run();
          showOverlay();
        } else if (target !== null) jump(target);
        else togglePause();
        break;
      // CH+/CH− leave the replay for the next channel, live.
      case 'channelUp':
        livePlayer.step(1);
        break;
      case 'channelDown':
        livePlayer.step(-1);
        break;
      case 'playPause':
        togglePause();
        break;
      case 'play':
        if (paused || status.ended) togglePause();
        break;
      case 'pause':
        if (!paused && !status.ended) togglePause();
        break;
      case 'rewind':
      case 'fastForward':
        nudge(k === 'fastForward' ? 1 : -1);
        break;
      case 'stop':
        livePlayer.close();
        break;
      case 'info':
        showOverlay();
        break;
    }
  };
  usePlayerKeys(onKey);
  const { quality, onSize } = useQuality(`${url}#${status.attempt}`);

  const length = programme.end - programme.start;
  const shown = target ?? position;
  const progress = Math.max(0, Math.min(1, (shown - programme.start) / length));
  const available = Math.max(0, Math.min(1, (now - programme.start) / length));

  return (
    <View style={styles.root}>
      {url && buffer && !failed && !status.ended ? (
        <Video
          fullscreenTarget
          // Browser: one <video> for the whole replay. A new one per stream lost the sound in Safari (it allows sound only
          // on an element started from a tap) and dropped iOS's full-screen player.
          key={Platform.OS === 'web' ? 'replay' : `${url}#${status.attempt}`}
          streamKey={`${url}#${status.attempt}`}
          onSize={onSize}
          onTracks={tracks.onTracks}
          audioTrack={tracks.audioTrack}
          textTrack={tracks.textTrack}
          url={url}
          live={false}
          lengthSeconds={Math.ceil((programme.end - from) / 60_000) * 60}
          onBandwidth={(bps) => recordSpeed(session.playlistId, bps)}
          buffer={buffer}
          paused={paused}
          seek={Platform.OS === 'web' ? rewind : undefined}
          style={StyleSheet.absoluteFill}
          onPlaying={() => {
            // The picture (re)started: its first seconds don't count as stalls (src/core/stallWatch.ts).
            if (!status.playing) watch.started();
            update({ playing: true, buffering: false, retries: 0 });
          }}
          onBuffering={(buffering) => {
            update({ buffering });
            // Stalled while playing: on Auto, maybe restart here with more buffer (the picture is frozen anyway).
            if (buffering && status.playing && watch.stall() && stepUp()) {
              watch.reset();
              jump(furthest() - reopenRewindMs);
            }
          }}
          onProgress={(seconds) => {
            const m = moved.current;
            if (seconds !== m.seconds) moved.current = { at: Date.now(), seconds, seen: m.seen || m.seconds !== -1 };
            // Browser: positions count from where the picture started. Apple's player sits at 0 while loading, then starts
            // at 60 (this provider's first HLS piece claims a minute but holds almost nothing).
            if (Platform.OS === 'web' && !status.playing) return;
            if (handleSkip(seconds)) return;
            const at = streamFrom + (status.base === null ? 0 : Math.max(0, seconds - status.base) * 1000);
            const state = replayState(at, furthest(), programme, Date.now());
            if (state !== 'playing') {
              if (state === 'end') finish();
              else onError();
              return;
            }
            reached.current = reached.current.from === from ? { from, at: Math.max(reached.current.at, at) } : { from, at };
            update((p) => (Math.floor(seconds) === Math.floor(p.seconds) && p.base !== null ? {} : { seconds, base: p.base ?? seconds }));
          }}
          onEnd={() => {
            // Stopping well before the programme's end is a dropped stream (or the provider's
            // short filler clip when there is no recording), not the end.
            if (replayReachedEnd(furthest(), programme, Date.now())) finish();
            else onError();
          }}
          onError={onError}
        />
      ) : null}

      <Pressable style={StyleSheet.absoluteFill} focusable={false} accessible={false} onPress={() => (overlay ? setOverlay(false) : showOverlay())} />

      {!failed && !status.ended && !paused && (url === undefined || !status.playing || status.buffering) ? (
        <View style={styles.center} pointerEvents="none">
          <ActivityIndicator size="large" color={colors.accentLight} />
        </View>
      ) : null}

      {cardCount ? (
        <ErrorCard
          title={t(status.ended ? 'player.replayEnded' : missing ? 'player.noRecording' : 'player.replayError')}
          hint={t(status.ended ? 'player.replayEndedHint' : missing ? 'player.noRecordingHint' : 'player.replayErrorHint')}
          actions={card}
          highlight={hl.card}
          onRun={(a) => a.run()}
        />
      ) : null}

      {target !== null ? (
        <View style={styles.bubble} pointerEvents="none">
          <Text weight="bold" size={32}>{time(target)}</Text>
        </View>
      ) : null}

      {overlay ? (
        <View style={styles.panel} pointerEvents="box-none">
          <View style={styles.panelInner}>
            <View style={styles.channelLine}>
              <View style={styles.badge}>
                <Text weight="semibold" size={12} color="#ffffff">{t('player.replay').toUpperCase()}</Text>
              </View>
              {channel.logo ? <Image source={{ uri: routeUrl(channel.logo) }} resizeMethod="resize" style={styles.logo} resizeMode="contain" /> : null}
              <Text weight="bold" size={20} numberOfLines={1} style={styles.flex}>
                {channel.name}
                {source && source.id !== channel.id ? (
                  <Text size={13} color={colors.textMuted}>{'  ·  '}{t('player.recordingFrom', { name: source.name })}</Text>
                ) : null}
              </Text>
              <QualityBadge quality={quality} />
            </View>
            <View style={styles.programme}>
              <Text weight="semibold" size={18} numberOfLines={1}>{programme.title}</Text>
              <Text size={13} color={colors.textMuted}>
                {formatDay(programme.start, lang)} · {time(programme.start)}–{time(programme.end)}
              </Text>
              <View style={[styles.timeRow, styles.timeline, onTimeline && styles.timelineFocused]}>
                <Text size={14} weight="semibold" color={target !== null ? colors.accentLight : colors.text}>{time(shown)}</Text>
                <View style={[styles.track, onTimeline && styles.trackFocused]}>
                  {available < 1 ? <View style={[local.available, { width: `${Math.round(available * 100)}%` }]} /> : null}
                  <View style={[styles.fill, onTimeline && styles.fillFocused, { width: `${Math.round(progress * 100)}%` }]} />
                </View>
                <Text size={13} color={colors.textMuted}>{time(programme.end)}</Text>
              </View>
            </View>
            <ActionBar
              actions={actions}
              highlight={hl.bar}
              onButtonLayout={(i, rect) => (barRects.current[i] = rect)}
              onRun={(a) => {
                a.run();
                showOverlay();
              }}
            />
            {(Platform.isTV || Platform.OS === 'web') && !cardCount ? <Text size={12} color={colors.textFaint}>{t('player.replayKeysHint')}</Text> : null}
          </View>
        </View>
      ) : null}
      {tracks.picker}
    </View>
  );
}

const local = StyleSheet.create({
  available: { position: 'absolute', top: 0, bottom: 0, left: 0, backgroundColor: 'rgba(255,255,255,0.18)' },
});
