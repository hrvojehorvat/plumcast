import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Platform, Pressable, StyleSheet, View } from 'react-native';
import { useLockSpatialNavigation } from 'react-tv-space-navigation';
import { episodeLabel, nextEpisode } from '../core/series';
import { formatClock, isFinished, movieSeekStep, resumeAt } from '../core/vod';
import { saveProgress } from '../data/movies';
import type { Playlist } from '../data/playlists';
import { getEpisodeProgress, saveEpisodeProgress } from '../data/series';
import { usePlaylists } from '../data/store';
import { fileSize } from '../data/fileSize';
import { recordSpeed } from '../data/netSpeed';
import { episodeUrl, movieUrl, useMovieInfo } from '../data/vod';
import { usePrefs } from '../data/prefs';
import { useI18n } from '../ui/i18n';
import { Text } from '../ui/Text';
import { colors } from '../ui/tokens';
import { useLatest, useQuery } from '../ui/useQuery';
import type { ButtonRect } from './barNav';
import type { PlayerKey } from './keys';
import { ActionBar, ErrorCard, QualityBadge, SeekTrack, fullscreenActions, moveHighlight, moveVertical, playerStyles as styles, sleepAction, splitHighlight, statsActions, useQuality, type Action } from './parts';
import { moviePlayer, type VodItem, type VodSession } from './store';
import { useTrackChoice } from './trackChoice';
import { usePlayerKeys } from './usePlayerKeys';
import { useSleepTimer } from './sleep';
import { averageBitrate } from '../core/netSpeed';
import { createStallWatch } from '../core/stallWatch';
import { useBufferLevel } from './useBufferLevel';
import { Video } from './Video';

const INFO_MS = 5000;
const SEEK_COMMIT_MS = 900;
const SAVE_EVERY_MS = 10_000;
const RETRIES = 2;
const RETRY_MS = 1500;
const TEN_MIN = 10 * 60_000;
/** Seconds before the next episode starts by itself. */
const NEXT_IN_S = 10;

const itemId = (item: VodItem) => (item.kind === 'movie' ? item.movie.id : item.episode.id);

function itemUrl(playlist: Playlist, item: VodItem) {
  return item.kind === 'movie' ? movieUrl(playlist, item.movie) : episodeUrl(playlist, item.episode);
}

/** Stores the position of the movie, or of the episode (and where the series is up to). */
function savePosition(playlistId: number, item: VodItem, positionMs: number, lengthMs: number | null, watched: boolean, notify: boolean) {
  if (item.kind === 'movie') return saveProgress(playlistId, item.movie.id, positionMs, lengthMs, watched, notify);
  const last = watched && !nextEpisode(item.seasons, item.episode.id);
  return saveEpisodeProgress(playlistId, item.series.id, item.episode, positionMs, lengthMs, watched, last, notify);
}

/** Starts the next episode, where it was left off if it was started before. */
async function playNext(session: VodSession) {
  const { item } = session;
  if (item.kind !== 'episode') return;
  const next = nextEpisode(item.seasons, item.episode.id);
  if (!next) return;
  const saved = await getEpisodeProgress(session.playlistId, [next.id]).catch(() => new Map());
  moviePlayer.openEpisode(session.playlistId, item.series, item.seasons, next, resumeAt(saved.get(next.id) ?? null) ?? 0);
}

/**
 * Full-screen movie / episode playback. These are files, so seeking happens inside the open
 * stream; ◀/▶ collect a target first (growing steps) and jump once the keys rest. At the end of
 * an episode the next one starts after a short countdown.
 */
export function VodPlayer({ session }: { session: VodSession }) {
  const { t } = useI18n();
  const sleep = useSleepTimer();
  const { playbackStats } = usePrefs();
  const { list } = usePlaylists();
  const playlist = list.find((p) => p.id === session.playlistId) ?? null;
  const { item } = session;
  const id = itemId(item);
  const movie = item.kind === 'movie' ? item.movie : null;
  const next = item.kind === 'episode' ? nextEpisode(item.seasons, item.episode.id) : null;
  const info = useMovieInfo(playlist, movie?.id ?? null);
  const { lock, unlock } = useLockSpatialNavigation();

  const url = useQuery(playlist ? `${playlist.id}|${item.kind}|${id}` : null, () => itemUrl(playlist!, item));
  const tracks = useTrackChoice(url ?? '');

  // The video's average bitrate, for Auto buffer: the provider's number, else file size ÷ length (one small
  // request, remembered), else none. Undefined while still finding out.
  const listed = item.kind === 'movie' ? (info === undefined ? undefined : (info?.bitrateBps ?? null)) : item.episode.bitrateBps;
  const lengthMs = item.kind === 'movie' ? (info?.durationMs ?? item.movie.progress?.durationMs ?? null) : item.episode.durationMs;
  const sizeKey = listed === null && url && lengthMs ? `${session.playlistId}:${item.kind}:${id}` : null;
  const averaged = useQuery(sizeKey, async () => averageBitrate(await fileSize(sizeKey!, url!), lengthMs));
  const bitrateBps = listed !== null ? listed : sizeKey ? averaged : url === undefined ? undefined : null;
  // How far to load ahead, decided once per video before it starts.
  const { level: buffer, headStart, stepUp } = useBufferLevel(`${item.kind}|${id}`, session.playlistId, bitrateBps, session.startMs > 0);
  // Auto: a stall can move the buffer up a level (src/core/stallWatch.ts), one watch per video.
  const [stallWatch, setStallWatch] = useState(() => ({ id, watch: createStallWatch() }));
  if (stallWatch.id !== id) setStallWatch({ id, watch: createStallWatch() });
  const watch = stallWatch.watch;

  // Position and length in ms. The start of the current attempt is where a retry picks up.
  const [positionMs, setPositionMs] = useState(session.startMs);
  const [durationMs, setDurationMs] = useState<number | null>(null);
  const length = durationMs ?? (item.kind === 'movie' ? (info?.durationMs ?? item.movie.progress?.durationMs) : item.episode.durationMs) ?? null;
  const [attempt, setAttempt] = useState({ n: 0, fromMs: session.startMs, retries: 0 });
  const [playing, setPlaying] = useState(false);
  const [buffering, setBuffering] = useState(false);
  const [failed, setFailed] = useState(false);
  const [ended, setEnded] = useState(false);
  const [paused, setPaused] = useState(false);
  const [seekReq, setSeekReq] = useState<{ seconds: number } | null>(null);
  const broken = url === null || failed;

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
  const keepOverlay = paused || target !== null || ended || broken || !playing;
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

  // Saves the position every few seconds, and once more (visibly) when the player closes.
  const latest = useLatest({ positionMs, length, playing, ended });
  useEffect(() => {
    if (!playlist) return;
    const save = (notify: boolean) => {
      const { positionMs: at, length: of, playing: started, ended: done } = latest.current;
      if (!started && !done) return;
      const watched = done || isFinished(at, of);
      savePosition(playlist.id, item, watched ? (of ?? at) : at, of, watched, notify).catch((error: unknown) =>
        console.warn('[player] could not save the position', error instanceof Error ? error.message : error),
      );
    };
    const timer = setInterval(() => save(false), SAVE_EVERY_MS);
    return () => {
      clearInterval(timer);
      save(true);
    };
  }, [playlist, item, latest]);

  // Episode over: count down, then the next one.
  const [countdown, setCountdown] = useState(NEXT_IN_S);
  const counting = ended && next !== null;
  useEffect(() => {
    if (!counting) return;
    if (countdown <= 0) {
      void playNext(session);
      return;
    }
    const timer = setTimeout(() => setCountdown((n) => n - 1), 1000);
    return () => clearTimeout(timer);
  }, [counting, countdown, session]);
  useEffect(() => () => clearTimeout(seekTimer.current), []);

  const restartAt = (ms: number) => {
    setFailed(false);
    setEnded(false);
    setPlaying(false);
    setPaused(false);
    setPositionMs(ms);
    setAttempt((a) => ({ n: a.n + 1, fromMs: ms, retries: 0 }));
  };

  const clampTarget = (ms: number) => Math.max(0, length ? Math.min(ms, length - 5_000) : ms);

  const jump = (to: number) => {
    clearTimeout(seekTimer.current);
    presses.current = 0;
    setTarget(null);
    setHighlight(-1);
    const at = clampTarget(to);
    if (ended || broken) return restartAt(at);
    setPositionMs(at);
    watch.started();
    setSeekReq({ seconds: at / 1000 });
    setPaused(false);
  };

  const nudge = (direction: 1 | -1) => {
    showOverlay();
    const step = movieSeekStep(presses.current++);
    const next = clampTarget((target ?? positionMs) + direction * step);
    setTarget(next);
    clearTimeout(seekTimer.current);
    seekTimer.current = setTimeout(() => jump(next), SEEK_COMMIT_MS);
  };

  /** Dragging on the progress line (finger / mouse): show the target, jump when let go (SeekTrack). */
  const scrubAt = (fraction: number) => clampTarget(fraction * (length ?? 0));
  const scrub = (fraction: number) => {
    clearTimeout(seekTimer.current);
    presses.current = 0;
    setTarget(scrubAt(fraction));
    showOverlay();
  };
  const cancelScrub = () => {
    setTarget(null);
    showOverlay();
  };

  const togglePause = () => {
    if (ended) jump(0);
    else setPaused((p) => !p);
    showOverlay();
  };

  const onError = () => {
    setPlaying(false);
    if (attempt.retries < RETRIES) {
      const retries = attempt.retries + 1;
      // Pick up where it stopped, not where this attempt began.
      setTimeout(() => setAttempt((a) => ({ n: a.n + 1, fromMs: latest.current.positionMs, retries })), RETRY_MS * retries);
    } else {
      setFailed(true);
      showOverlay();
    }
  };

  const close: Action = { key: 'close', icon: 'close', label: t('player.close'), run: moviePlayer.close };
  const actions: Action[] = [
    { key: 'pause', icon: paused || ended ? 'play' : 'pause', label: t(paused || ended ? 'player.play' : 'player.pause'), run: togglePause },
    { key: 'back', icon: 'rewind', label: t('player.back10'), run: () => jump(positionMs - TEN_MIN) },
    { key: 'fwd', icon: 'forward', label: t('player.forward10'), run: () => jump(positionMs + TEN_MIN) },
    { key: 'start', icon: 'catchup', label: t('player.restart'), run: () => jump(0) },
    ...(next ? [{ key: 'nextEp', icon: 'next' as const, label: t('series.nextEpisode'), run: () => void playNext(session) }] : []),
    ...tracks.actions,
    sleepAction(sleep, t),
    ...statsActions(playbackStats, t),
    ...fullscreenActions(t),
    close,
  ];
  const card: Action[] = counting
    ? [{ key: 'next', icon: 'next', label: t('series.playNow'), run: () => void playNext(session) }, close]
    : ended
    ? [{ key: 'again', icon: 'catchup', label: t('player.watchAgain'), run: () => jump(0) }, close]
    : broken
      ? [{ key: 'retry', icon: 'catchup', label: t('player.tryAgain'), run: () => restartAt(positionMs) }, close]
      : [];
  const cardCount = ended || broken ? 2 : 0;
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
        else moviePlayer.close();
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
      case 'playPause':
        togglePause();
        break;
      case 'play':
        if (paused || ended) togglePause();
        break;
      case 'pause':
        if (!paused && !ended) togglePause();
        break;
      case 'rewind':
      case 'fastForward':
        nudge(k === 'fastForward' ? 1 : -1);
        break;
      case 'stop':
        moviePlayer.close();
        break;
      case 'info':
        showOverlay();
        break;
      default:
        break;
    }
  };
  usePlayerKeys(onKey);
  const { quality, onSize } = useQuality(`${url}#${attempt.n}`);

  const shown = target ?? positionMs;
  const progress = length ? Math.max(0, Math.min(1, shown / length)) : 0;

  return (
    <View style={styles.root}>
      {url && buffer && !broken && !ended ? (
        <Video
          fullscreenTarget
          key={`${url}#${attempt.n}`}
          onSize={onSize}
          onTracks={tracks.onTracks}
          audioTrack={tracks.audioTrack}
          textTrack={tracks.textTrack}
          url={url}
          live={false}
          paused={paused}
          onPausedChange={setPaused}
          startAt={attempt.fromMs / 1000}
          seek={seekReq}
          style={StyleSheet.absoluteFill}
          onPlaying={() => {
            // The picture (re)started: its first seconds don't count as stalls (src/core/stallWatch.ts).
            if (!latest.current.playing) watch.started();
            setPlaying(true);
            setBuffering(false);
            setAttempt((a) => (a.retries ? { ...a, retries: 0 } : a));
          }}
          onBuffering={(b) => {
            setBuffering(b);
            // Stalled while playing: on Auto, maybe restart here with more buffer (the picture is frozen anyway).
            if (b && latest.current.playing && watch.stall() && stepUp()) {
              watch.reset();
              restartAt(latest.current.positionMs);
            }
          }}
          onDuration={(s) => setDurationMs(s * 1000)}
          onBandwidth={(bps) => recordSpeed(session.playlistId, bps)}
          buffer={buffer}
          headStart={headStart}
          averageBps={bitrateBps ?? null}
          onProgress={(s) => {
            // The first reports can still be 0 before the start position is applied.
            if (s === 0 && attempt.fromMs > 0) return;
            setPositionMs((p) => (Math.abs(p - s * 1000) < 500 ? p : s * 1000));
          }}
          onEnd={() => {
            // Stopping long before the end is a dropped connection, not the end.
            if (length && length - latest.current.positionMs > 3 * 60_000) return onError();
            setEnded(true);
            setPlaying(false);
            showOverlay();
          }}
          onError={onError}
        />
      ) : null}

      <Pressable style={StyleSheet.absoluteFill} focusable={false} accessible={false} onPress={() => (overlay ? setOverlay(false) : showOverlay())} />

      {!broken && !ended && !paused && (url === undefined || !playing || buffering) ? (
        <View style={styles.center} pointerEvents="none">
          <ActivityIndicator size="large" color={colors.accentLight} />
        </View>
      ) : null}

      {cardCount ? (
        <ErrorCard
          icon={ended ? (counting ? 'next' : 'check') : 'alert'}
          title={counting ? t('series.nextIn', { s: countdown }) : t(ended ? (movie ? 'movies.ended' : 'series.ended') : movie ? 'movies.error' : 'series.error')}
          hint={
            counting && next
              ? [episodeLabel(next), next.title].filter(Boolean).join('  ·  ')
              : t(ended ? (movie ? 'movies.endedHint' : 'series.endedHint') : 'movies.errorHint')
          }
          actions={card}
          highlight={hl.card}
          onRun={(a) => a.run()}
        />
      ) : null}

      {target !== null ? (
        <View style={styles.bubble} pointerEvents="none">
          <Text weight="bold" size={32}>{formatClock(target)}</Text>
        </View>
      ) : null}

      {overlay ? (
        <View style={styles.panel} pointerEvents="box-none">
          <View style={styles.panelInner}>
            <View style={styles.channelLine}>
              <Text weight="bold" size={20} numberOfLines={1} style={styles.flex}>{session.title}</Text>
              <QualityBadge quality={quality} />
            </View>
            <View style={[styles.timeRow, styles.timeline, onTimeline && styles.timelineFocused]}>
              <Text size={14} weight="semibold" color={target !== null ? colors.accentLight : colors.text}>{formatClock(shown)}</Text>
              <SeekTrack focused={onTimeline} disabled={!length} onScrub={scrub} onScrubEnd={(f) => jump(scrubAt(f))} onCancel={cancelScrub}>
                <View style={[styles.fill, onTimeline && styles.fillFocused, { width: `${Math.round(progress * 1000) / 10}%` }]} />
              </SeekTrack>
              <Text size={13} color={colors.textMuted}>{length ? formatClock(length) : '–:––'}</Text>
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
