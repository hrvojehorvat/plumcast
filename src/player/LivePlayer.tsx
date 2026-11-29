import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Image, Platform, Pressable, StyleSheet, View } from 'react-native';
import { useLockSpatialNavigation } from 'react-tv-space-navigation';
import { replayDays } from '../core/catchup';
import { liveBuffer } from '../core/liveDelay';
import { isHlsUrl } from '../core/streams';
import { createLiveReconnect, isStuck } from '../core/liveReconnect';
import { useTimeFormat } from '../ui/useTimeFormat';
import { addRecent, channelByNumber, setFavorite } from '../data/live';
import { useNowNext } from '../data/epg';
import { usePlaylists } from '../data/store';
import { recordSpeed } from '../data/netSpeed';
import { usePrefs } from '../data/prefs';
import { freshReading } from '../live/accountBusy';
import { useStreamUrl } from '../live/useLive';
import { useI18n } from '../ui/i18n';
import { useLatest } from '../ui/useQuery';
import { Icon } from '../ui/Icon';
import { Text } from '../ui/Text';
import { colors } from '../ui/tokens';
import { moveAcrossLines, type ButtonRect } from './barNav';
import { addDigit, type PlayerKey } from './keys';
import { ActionBar, ErrorCard, moveHighlight, playerStyles as styles, splitHighlight, statsActions, type Action } from './parts';
import { ReplayPlayer } from './ReplayPlayer';
import { VodPlayer } from './VodPlayer';
import { livePlayer, useLiveSession, useVodSession, vodKey, type LiveSession } from './store';
import { usePlayerKeys } from './usePlayerKeys';
import { Video } from './Video';

const INFO_MS = 6000;
const DIGIT_MS = 1500;

/** Mounted once at the root; shows the full-screen player while a session is open (live or replay). */
export function LivePlayerHost() {
  const session = useLiveSession();
  const vod = useVodSession();
  if (vod) return <VodPlayer key={vodKey(vod)} session={vod} />;
  if (!session) return null;
  return session.replay ? <ReplayPlayer session={session} replay={session.replay} /> : <LivePlayer session={session} />;
}

interface Playback {
  url: string | null;
  attempt: number;
  playing: boolean;
  buffering: boolean;
  failed: boolean;
  /** The picture was on and the stream dropped: reconnecting quietly. */
  reconnecting: boolean;
  /** Drops since the channel opened, for the live stats. */
  drops: number;
}
const freshPlayback = (url: string | null): Playback => ({ url, attempt: 0, playing: false, buffering: false, failed: false, reconnecting: false, drops: 0 });

function LivePlayer({ session }: { session: LiveSession }) {
  const { t } = useI18n();
  const { liveStats, liveDelay } = usePrefs();
  const { list: playlistList } = usePlaylists();
  const playlist = playlistList.find((p) => p.id === session.playlistId) ?? null;
  const channel = session.current;
  const info = useNowNext(playlist, channel.id);
  const { lock, unlock } = useLockSpatialNavigation();

  const url = useStreamUrl(playlist, channel);
  // Read once per player: a new reserve would restart the stream. Only an HLS link can play behind live
  // (an M3U link may be anything; an account may offer only MPEG-TS).
  const [delayBuffer] = useState(() => liveBuffer(liveDelay));
  // The account reading from just before this opened (src/live/accountBusy.ts), for the live stats. While we
  // play, the server counts our stream too, so it isn't read again here.
  const [account] = useState(() => (session.playlistId ? freshReading(session.playlistId) : null));
  const reserve = url && isHlsUrl(url) ? delayBuffer : null;
  // Some M3U lists put files (movies) among the channels: those end for real, so their end is no drop.
  const finite = useRef(false);
  useEffect(
    () => () => {
      finite.current = false;
    },
    [url],
  );
  // Playback status belongs to one URL; a new channel starts fresh.
  const [playback, setPlayback] = useState<Playback>(() => freshPlayback(null));
  const status = playback.url === url ? playback : freshPlayback(url ?? null);
  const update = (patch: Partial<Playback>) => setPlayback((p) => ({ ...(p.url === url ? p : freshPlayback(url ?? null)), ...patch }));
  const failed = url === null || status.failed;

  const [overlay, setOverlay] = useState(true);
  const [activity, setActivity] = useState(0);
  const [highlight, setHighlight] = useState(-1);
  const [digits, setDigits] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const digitTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const barRects = useRef<(ButtonRect | undefined)[]>([]);

  // Info shows for a few seconds on every channel change.
  const [infoFor, setInfoFor] = useState(channel.id);
  if (infoFor !== channel.id) {
    setInfoFor(channel.id);
    setOverlay(true);
  }
  const showOverlay = () => {
    setOverlay(true);
    setActivity((n) => n + 1);
  };
  useEffect(() => {
    if (!overlay) return;
    const id = setTimeout(() => {
      setOverlay(false);
      setHighlight(-1);
    }, INFO_MS);
    return () => clearTimeout(id);
  }, [overlay, activity, channel.id]);

  // The app's own focus navigation stays still while the player has the remote.
  useEffect(() => {
    lock();
    return () => unlock();
  }, [lock, unlock]);

  // Remember the channel as recently watched.
  const playlistId = playlist?.id;
  useEffect(() => {
    if (playlistId) void addRecent(playlistId, channel.id).catch(() => undefined);
  }, [playlistId, channel.id]);

  useEffect(() => () => clearTimeout(digitTimer.current), []);


  // A dropped stream (another device took the connection, a network hiccup) reconnects quietly, and keeps
  // trying once the picture was on (src/core/liveReconnect.ts). One policy per channel.
  const [reconnect, setReconnect] = useState(() => ({ url, policy: createLiveReconnect() }));
  if (reconnect.url !== url) setReconnect({ url, policy: createLiveReconnect() });
  const retryTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(
    () => () => {
      clearTimeout(retryTimer.current);
      retryTimer.current = undefined;
    },
    [url],
  );
  const onEnd = () => {
    if (!finite.current) onDrop();
  };
  const onDrop = () => {
    // Already waiting to reconnect (an error and the watchdog can both report the same drop).
    if (retryTimer.current !== undefined) return;
    const delay = reconnect.policy.drop();
    if (__DEV__) console.warn('[player] live drop →', delay === null ? 'give up' : `reconnect in ${delay} ms`);
    if (delay === null) {
      update({ playing: false, failed: true });
      showOverlay();
      return;
    }
    update({ playing: false, reconnecting: reconnect.policy.hasPlayed(), drops: status.drops + 1 });
    retryTimer.current = setTimeout(() => {
      retryTimer.current = undefined;
      update({ attempt: status.attempt + 1 });
    }, delay);
  };

  // The picture standing still: Media3 can wait forever on a connection that went quiet (an HLS playlist
  // that stops moving). A cut `.ts` stream ends cleanly instead, which onEnd catches.
  const lastMoved = useRef({ at: 0, position: -1, seenMoving: false });
  const onProgress = (position: number) => {
    const last = lastMoved.current;
    if (position !== last.position) lastMoved.current = { at: Date.now(), position, seenMoving: last.seenMoving || last.position !== -1 };
  };
  const dropRef = useLatest(onDrop);
  useEffect(() => {
    if (!status.playing || failed) return;
    lastMoved.current = { at: Date.now(), position: -1, seenMoving: false };
    const id = setInterval(() => {
      if (!finite.current && isStuck(Date.now(), lastMoved.current.at, lastMoved.current.seenMoving)) {
        if (__DEV__) console.warn('[player] live picture stuck');
        dropRef.current();
      }
    }, 2000);
    return () => clearInterval(id);
  }, [status.playing, failed, status.attempt, dropRef]);

  const toggleFavorite = () => {
    if (!playlist) return;
    const favorite = !channel.favorite;
    livePlayer.patchCurrent({ favorite });
    void setFavorite(playlist.id, channel.id, favorite);
  };

  const now = info?.now;
  const next = info?.next;
  // What's on now on a channel that records can be watched from its start.
  const restartable = replayDays(channel) > 0 && now ? now : null;
  const openArchive = () => {
    livePlayer.close();
    router.push(`/catchup/${encodeURIComponent(channel.id)}`);
  };

  const actions: Action[] = [
    { key: 'fav', icon: 'star', filled: channel.favorite, label: t(channel.favorite ? 'player.unfavorite' : 'player.favorite'), run: toggleFavorite },
    ...(session.previous ? [{ key: 'last', icon: 'undo' as const, label: t('player.lastChannel'), run: livePlayer.back }] : []),
    ...(restartable && playlist
      ? [{ key: 'restart', icon: 'catchup' as const, label: t('player.fromStart'), run: () => livePlayer.openReplay(playlist.id, session.list, channel, restartable) }]
      : []),
    ...(replayDays(channel) > 0 ? [{ key: 'archive', icon: 'archive' as const, label: t('player.catchup'), run: openArchive }] : []),
    { key: 'down', icon: 'up' as const, label: t('player.channelDown'), run: () => livePlayer.step(-1) },
    { key: 'up', icon: 'down' as const, label: t('player.channelUp'), run: () => livePlayer.step(1) },
    // Live stats come with the live delay: no delay (or no HLS link), no stats button.
    ...(reserve ? statsActions(liveStats, t, 'liveStats') : []),
    { key: 'close', icon: 'close' as const, label: t('player.close'), run: livePlayer.close },
  ];

  // A channel that won't play: a card with its own buttons, first in the remote's ◀/▶ row.
  const card: Action[] = failed
    ? [
        { key: 'retry', icon: 'catchup', label: t('player.tryAgain'), run: () => { setHighlight(-1); reconnect.policy.reset(); update({ failed: false, playing: false, attempt: status.attempt + 1 }); } },
        { key: 'close', icon: 'close', label: t('player.close'), run: livePlayer.close },
      ]
    : [];
  const row = [...card, ...actions];
  const cardCount = failed ? 2 : 0;
  const hl = splitHighlight(highlight, cardCount);
  // Moving inside the panel (▲▼ move there) vs. just watching (▲▼ zap). The progress line is only
  // information: live TV can't be rewound from it (From start / Catch-up do that).
  const inPanel = overlay && highlight !== -1;

  const commitDigits = async (value: string) => {
    setDigits('');
    const n = Number(value);
    const inList = session.list.find((c) => c.num === n);
    const target = inList ?? (await channelByNumber(session.playlistId, n).catch(() => null));
    if (target) livePlayer.tune(target);
    else {
      setNotice(t('player.noChannel', { n }));
      setTimeout(() => setNotice(null), 2500);
    }
  };

  const onKey = (key: PlayerKey) => {
    if (key.startsWith('digit')) {
      const value = addDigit(digits, key.slice(5));
      setDigits(value);
      clearTimeout(digitTimer.current);
      digitTimer.current = setTimeout(() => void commitDigits(value), DIGIT_MS);
      return;
    }
    switch (key) {
      case 'back':
        if (!cardCount && inPanel) {
          setOverlay(false);
          setHighlight(-1);
        } else livePlayer.close();
        break;
      // CH+/CH− always zap and follow the numbers.
      case 'channelDown':
        livePlayer.step(-1);
        break;
      case 'channelUp':
        livePlayer.step(1);
        break;
      case 'up':
      case 'down': {
        // Just watching: arrows follow the list on screen (▲ = channel above).
        if (!inPanel) {
          livePlayer.step(key === 'up' ? -1 : 1);
          break;
        }
        // In the panel: the error card's buttons (if any) above the action buttons.
        showOverlay();
        const onCard = hl.effective < cardCount;
        if (onCard) {
          if (key === 'down') setHighlight(cardCount);
          break;
        }
        // The buttons wrap onto two lines on a TV: ▲▼ move between them first.
        const line = moveAcrossLines(barRects.current.slice(0, actions.length), hl.bar, key);
        if (line !== null) setHighlight(cardCount + line);
        else if (key === 'up' && cardCount) setHighlight(0);
        break;
      }
      case 'left':
      case 'right':
        showOverlay();
        setHighlight(moveHighlight(hl.effective, key, row.length));
        break;
      case 'select':
        if (cardCount || (overlay && highlight !== -1)) {
          row[hl.effective]?.run();
          showOverlay();
        } else {
          // OK opens the panel on its first button.
          showOverlay();
          setHighlight(cardCount);
        }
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

  const time = useTimeFormat();

  return (
    <View style={styles.root}>
      {url && !failed ? (
        <Video
          key={`${url}#${status.attempt}`}
          url={url}
          liveBuffer={reserve}
          liveDrops={status.drops}
          liveAccount={account}
          style={StyleSheet.absoluteFill}
          onBandwidth={(bps) => recordSpeed(session.playlistId, bps)}
          onPlaying={() => {
            reconnect.policy.pictureUp();
            update({ playing: true, buffering: false, reconnecting: false });
          }}
          onBuffering={(buffering) => update({ buffering })}
          onProgress={onProgress}
          onError={onDrop}
          onEnd={onEnd}
          onDuration={(seconds) => {
            // Live HLS reports its window (~60 s) as a length: only a non-HLS link with a length is a file.
            if (url && !isHlsUrl(url) && seconds > 0 && Number.isFinite(seconds)) finite.current = true;
          }}
        />
      ) : null}

      {/* Phones: tap the picture to show / hide the info. */}
      <Pressable
        style={StyleSheet.absoluteFill}
        focusable={false}
        accessible={false}
        onPress={() => (overlay ? setOverlay(false) : showOverlay())}
      />

      {!failed && (!status.playing || status.buffering) ? (
        <View style={styles.center} pointerEvents="none">
          <ActivityIndicator size="large" color={colors.accentLight} />
          {status.reconnecting ? <Text size={16} style={liveStyles.reconnecting}>{t('player.reconnecting')}</Text> : null}
        </View>
      ) : null}

      {failed ? <ErrorCard title={t('player.error')} hint={t('player.errorHint')} actions={card} highlight={hl.card} onRun={(a) => a.run()} /> : null}

      {digits || notice ? (
        <View style={styles.bubble} pointerEvents="none">
          <Text weight="bold" size={digits ? 44 : 18}>{digits || notice}</Text>
        </View>
      ) : null}

      {overlay ? (
        <View style={styles.panel} pointerEvents="box-none">
          <View style={styles.panelInner}>
            <View style={styles.channelLine}>
              {channel.num !== null ? <Text weight="bold" size={22} color={colors.accentLight}>{channel.num}</Text> : null}
              {channel.logo ? <Image source={{ uri: channel.logo }} resizeMethod="resize" style={styles.logo} resizeMode="contain" /> : null}
              <Text weight="bold" size={22} numberOfLines={1} style={styles.flex}>{channel.name}</Text>
              {channel.favorite ? <Icon name="star" size={20} color={colors.accentLight} filled /> : null}
            </View>
            {now ? (
              <View style={styles.programme}>
                <Text weight="semibold" size={17} numberOfLines={1}>
                  <Text weight="semibold" size={13} color={colors.accentLight}>{t('live.now').toUpperCase()}  </Text>
                  {now.title}
                </Text>
                <View style={styles.timeRow}>
                  <Text size={13} color={colors.textMuted}>{time(now.start)}</Text>
                  <View style={styles.track}>
                    <View style={[styles.fill, { width: pct(info?.progress ?? 0) }]} />
                  </View>
                  <Text size={13} color={colors.textMuted}>{time(now.end)}</Text>
                </View>
                {next ? (
                  <Text size={14} color={colors.textSoft} numberOfLines={1}>
                    <Text weight="semibold" size={13} color={colors.textMuted}>{t('live.next').toUpperCase()}  </Text>
                    {time(next.start)} · {next.title}
                  </Text>
                ) : null}
              </View>
            ) : (
              <Text size={14} color={colors.textMuted}>{t('live.noGuide')}</Text>
            )}
            <ActionBar
              actions={actions}
              highlight={hl.bar}
              onButtonLayout={(i, rect) => (barRects.current[i] = rect)}
              onRun={(a) => {
                a.run();
                showOverlay();
              }}
            />
            {Platform.isTV || Platform.OS === 'web' ? <Text size={12} color={colors.textFaint}>{t(inPanel ? 'player.panelKeysHint' : 'player.keysHint')}</Text> : null}
          </View>
        </View>
      ) : null}
    </View>
  );
}

const pct = (fraction: number) => `${Math.round(Math.max(0, Math.min(1, fraction)) * 100)}%` as const;

const liveStyles = StyleSheet.create({
  reconnecting: { marginTop: 12, textShadowColor: 'rgba(0,0,0,0.8)', textShadowRadius: 6 },
});
