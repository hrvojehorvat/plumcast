import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { SpatialNavigationView, SpatialNavigationVirtualizedList, useLockSpatialNavigation, type SpatialNavigationVirtualizedListRef } from 'react-tv-space-navigation';
import { FAVORITES, isVirtual, listChannels, resetChannelOrder, saveChannelOrder, type Channel } from '../../data/live';
import type { Playlist } from '../../data/playlists';
import { activePlaylist, usePlaylists } from '../../data/store';
import { ChannelRow, ROW_GAP, ROW_HEIGHT } from '../../live/ChannelRow';
import { useLiveCategories } from '../../live/useLive';
import { usePlayerKeys } from '../../player/usePlayerKeys';
import { Button } from '../../ui/Button';
import { Focusable } from '../../ui/Focusable';
import { useI18n } from '../../ui/i18n';
import { Text } from '../../ui/Text';
import { tv } from '../../ui/tokens';
import { themed, useColors } from '../../ui/theme';

/** A channel picked up: where it started (Back puts it there again) and where it is now. */
interface Carry {
  from: number;
  at: number;
  /** The list before the pick-up, for Back. */
  before: Channel[];
}

/**
 * Reorder the channels of one category or of Favorites: OK picks a channel up, ▲ ▼ carry it (holding
 * repeats), OK puts it down and saves at once, Back puts it back where it was. No save button.
 * Like Edit categories, the list on screen is what counts while editing: saves don't reload it, and
 * they run one after another so a later move is never overtaken.
 */
export default function ChannelOrderScreen() {
  const colors = useColors();
  const styles = useStyles();
  const { t } = useI18n();
  const playlist = activePlaylist(usePlaylists());
  const { category } = useLocalSearchParams<{ category?: string }>();
  const list = typeof category === 'string' ? category : null;
  // Only a provider category or Favorites has its own order.
  if (!playlist || !list || (isVirtual(list) && list !== FAVORITES)) {
    return (
      <View style={styles.root}>
        <Text color={colors.textSoft}>{t('live.noChannels')}</Text>
      </View>
    );
  }
  return <Reorder playlist={playlist} list={list} />;
}

function Reorder({ playlist, list }: { playlist: Playlist; list: string }) {
  const colors = useColors();
  const styles = useStyles();
  const { t } = useI18n();
  const name = useLiveCategories(playlist)?.find((c) => c.id === list)?.name ?? '';
  const [items, setItems] = useState<Channel[] | null>(null);
  // Bumped after "Reset": the only time the list is read again.
  const [loaded, setLoaded] = useState(0);
  const [carry, setCarry] = useState<Carry | null>(null);
  const [width, setWidth] = useState(0);
  const listRef = useRef<SpatialNavigationVirtualizedListRef>(null);
  const saving = useRef<Promise<void>>(Promise.resolve());

  useEffect(() => {
    let cancelled = false;
    void listChannels(playlist.id, list).then((channels) => !cancelled && setItems(channels));
    return () => {
      cancelled = true;
    };
  }, [playlist.id, list, loaded]);

  // Arriving (and after Reset): the remote starts on the first channel, not wherever it was before.
  const ready = items !== null && items.length > 0 && width > 0;
  useEffect(() => {
    if (!ready) return;
    const id = setTimeout(() => listRef.current?.focus(0), 0);
    return () => clearTimeout(id);
  }, [ready, loaded]);

  /** Runs saves in order. */
  const save = (task: () => Promise<void>) => {
    saving.current = saving.current.then(task).catch((error: unknown) => console.warn('Channel order not saved', error));
  };

  const focusRow = (index: number) => setTimeout(() => listRef.current?.focus(index), 0);

  const pickUp = (index: number) => {
    if (!items) return;
    setCarry({ from: index, at: index, before: items });
  };
  const carryBy = (delta: -1 | 1) => {
    if (!carry || !items) return;
    const to = carry.at + delta;
    if (to < 0 || to >= items.length) return;
    const next = [...items];
    [next[carry.at], next[to]] = [next[to], next[carry.at]];
    setItems(next);
    setCarry({ ...carry, at: to });
    focusRow(to);
  };
  const putDown = () => {
    if (!carry || !items) return;
    setCarry(null);
    focusRow(carry.at);
    if (carry.at === carry.from) return;
    const ids = items.map((c) => c.id);
    save(() => saveChannelOrder(playlist.id, list, ids));
  };
  const cancel = () => {
    if (!carry) return;
    setItems(carry.before);
    setCarry(null);
    focusRow(carry.from);
  };

  return (
    <View style={styles.root}>
      <Text weight="bold" size={tv.title} style={styles.title} accessibilityRole="header">{t('order.title', { list: name })}</Text>
      <Text size={14} color={colors.textSoft}>{carry ? t('order.carrying') : t('order.hint')}</Text>
      <SpatialNavigationView direction="vertical" style={styles.body}>
        <SpatialNavigationView direction="horizontal" style={styles.buttons}>
          <Button compact variant="primary" icon="check" label={t('common.done')} onPress={() => (router.canGoBack() ? router.back() : router.navigate('/live'))} />
          <Button compact icon="refresh" label={t(list === FAVORITES ? 'order.resetFavorites' : 'order.reset')} onPress={() => save(() => resetChannelOrder(playlist.id, list).then(() => setLoaded((n) => n + 1)))} />
        </SpatialNavigationView>
        <View style={styles.listFill} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
          {items === null || width === 0 ? (
            <Text size={13} color={colors.textMuted}>{t('live.loading')}</Text>
          ) : items.length === 0 ? (
            <Text size={13} color={colors.textMuted}>{t('live.noChannels')}</Text>
          ) : (
            <SpatialNavigationVirtualizedList
              ref={listRef}
              key={loaded}
              data={items}
              itemSize={ROW_HEIGHT + ROW_GAP}
              orientation="vertical"
              scrollBehavior="stick-to-start"
              additionalItemsRendered={6}
              renderItem={({ item, index }: { item: Channel; index: number }) => (
                <Focusable accessibilityLabel={t('order.pickUp', { name: item.name })} onSelect={() => pickUp(index)} style={{ width }}>
                  {({ isFocused }) => <ChannelRow channel={item} playlist={playlist} focused={isFocused} lifted={carry?.at === index} />}
                </Focusable>
              )}
            />
          )}
        </View>
      </SpatialNavigationView>
      {carry ? <CarryKeys onMove={carryBy} onPut={putDown} onCancel={cancel} /> : null}
    </View>
  );
}

/**
 * While a channel is carried, the remote moves it instead of the focus: the screen's navigation is
 * locked and this layer gets every key (as a dialog does).
 */
function CarryKeys({ onMove, onPut, onCancel }: { onMove: (delta: -1 | 1) => void; onPut: () => void; onCancel: () => void }) {
  const { lock, unlock } = useLockSpatialNavigation();
  useEffect(() => {
    lock();
    return () => unlock();
  }, [lock, unlock]);
  usePlayerKeys((key) => {
    if (key === 'up') onMove(-1);
    else if (key === 'down') onMove(1);
    else if (key === 'select') onPut();
    else if (key === 'back') onCancel();
  });
  return null;
}

const useStyles = themed((colors) => ({
  root: { flex: 1, gap: 10, paddingHorizontal: tv.padX, paddingTop: tv.padTop, paddingBottom: tv.padBottom, backgroundColor: colors.bg },
  title: { letterSpacing: -1 },
  body: { flex: 1, gap: 12, maxWidth: 640, width: '100%' },
  buttons: { flexDirection: 'row', gap: 8 },
  listFill: { flex: 1, minHeight: 0, overflow: 'hidden' },
}));
