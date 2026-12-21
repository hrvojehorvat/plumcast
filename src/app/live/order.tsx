import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { FlatList, Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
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
import { useWideLayout } from '../../ui/useWideLayout';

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
 * Phone: a tap picks a channel up, a tap on another row puts it there, a tap on itself (or Back) cancels.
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
  const wide = useWideLayout();
  const insets = useSafeAreaInsets();
  const saving = useRef<Promise<void>>(Promise.resolve());

  useEffect(() => {
    let cancelled = false;
    void listChannels(playlist.id, list).then((channels) => !cancelled && setItems(channels));
    return () => {
      cancelled = true;
    };
  }, [playlist.id, list, loaded]);

  // Arriving (and after Reset): the remote starts on the first channel, not wherever it was before.
  const ready = wide && items !== null && items.length > 0 && width > 0;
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
  /** Phone: the picked-up channel goes straight to the tapped row (the rows in between shift by one). */
  const placeAt = (index: number) => {
    if (!carry || !items) return;
    setCarry(null);
    if (index === carry.at) return;
    const next = [...items];
    const [moved] = next.splice(carry.at, 1);
    next.splice(index, 0, moved);
    setItems(next);
    save(() => saveChannelOrder(playlist.id, list, next.map((c) => c.id)));
  };
  const cancel = () => {
    if (!carry) return;
    setItems(carry.before);
    setCarry(null);
    focusRow(carry.from);
  };

  const done = () => (router.canGoBack() ? router.back() : router.navigate('/live'));
  const reset = () => save(() => resetChannelOrder(playlist.id, list).then(() => setLoaded((n) => n + 1)));
  const resetLabel = t(list === FAVORITES ? 'order.resetFavorites' : 'order.reset');
  const status = items === null ? t('live.loading') : items.length === 0 ? t('live.noChannels') : null;

  if (!wide) {
    return (
      <View style={[styles.phone, { paddingTop: insets.top + 12 }]}>
        <Text weight="bold" size={30} style={styles.title} accessibilityRole="header">{t('order.title', { list: name })}</Text>
        <Text size={14} color={colors.textSoft}>{carry ? t('order.carryingTouch') : t('order.hintTouch')}</Text>
        <View style={styles.buttons}>
          <Button compact variant="primary" icon="check" label={t('common.done')} onPress={done} />
          <Button compact icon="refresh" label={resetLabel} onPress={reset} />
        </View>
        {status ? (
          <Text size={13} color={colors.textMuted}>{status}</Text>
        ) : (
          <FlatList
            key={loaded}
            data={items ?? []}
            keyExtractor={(c) => c.id}
            contentContainerStyle={styles.phoneList}
            renderItem={({ item, index }) => (
              <Pressable
                onPress={() => (carry ? placeAt(index) : pickUp(index))}
                accessibilityLabel={carry ? t('order.placeHere', { name: item.name }) : t('order.pickUp', { name: item.name })}
              >
                <ChannelRow channel={item} playlist={playlist} focused={false} lifted={carry?.at === index} />
              </Pressable>
            )}
            getItemLayout={(_, index) => ({ length: ROW_HEIGHT + ROW_GAP, offset: (ROW_HEIGHT + ROW_GAP) * index, index })}
            ItemSeparatorComponent={() => <View style={{ height: ROW_GAP }} />}
          />
        )}
        {/* Back while a channel is picked up: puts it down where it was. */}
        {carry ? <CarryKeys onMove={() => {}} onPut={cancel} onCancel={cancel} /> : null}
      </View>
    );
  }

  return (
    <View style={styles.root}>
      <Text weight="bold" size={tv.title} style={styles.title} accessibilityRole="header">{t('order.title', { list: name })}</Text>
      <Text size={14} color={colors.textSoft}>{carry ? t('order.carrying') : t('order.hint')}</Text>
      <SpatialNavigationView direction="vertical" style={styles.body}>
        <SpatialNavigationView direction="horizontal" style={styles.buttons}>
          <Button compact variant="primary" icon="check" label={t('common.done')} onPress={done} />
          <Button compact icon="refresh" label={resetLabel} onPress={reset} />
        </SpatialNavigationView>
        <View style={styles.listFill} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
          {status || width === 0 ? (
            <Text size={13} color={colors.textMuted}>{status ?? t('live.loading')}</Text>
          ) : (
            <SpatialNavigationVirtualizedList
              ref={listRef}
              key={loaded}
              data={items ?? []}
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
  phone: { flex: 1, gap: 10, paddingHorizontal: 20, backgroundColor: colors.bg },
  phoneList: { paddingTop: 4, paddingBottom: 24 },
}));
