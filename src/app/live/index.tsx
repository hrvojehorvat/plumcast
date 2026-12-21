import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { FlatList, Pressable, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { DefaultFocus, SpatialNavigationView, SpatialNavigationVirtualizedList, type SpatialNavigationNodeRef, type SpatialNavigationVirtualizedListRef } from 'react-tv-space-navigation';
import { clearList, FAVORITES, isVirtual, RECENT, removeFromList, type Channel, type ChannelList } from '../../data/live';
import type { Playlist } from '../../data/playlists';
import { activePlaylist, usePlaylists } from '../../data/store';
import { checkAccountBusy } from '../../live/accountBusy';
import { CATEGORY_ITEM, CategoryRow } from '../../live/CategoryRow';
import { ChannelRow, ROW_GAP, ROW_HEIGHT } from '../../live/ChannelRow';
import { ClearAllDialog } from '../../live/ClearAllDialog';
import { PreviewPane } from '../../live/PreviewPane';
import { UndoBar } from '../../live/UndoBar';
import { useUndoRemove } from '../../live/useUndoRemove';
import { defaultCategory, useChannels, useDebounced, useLiveCategories, type CategoryItem } from '../../live/useLive';
import { livePlayer, useLiveSession } from '../../player/store';
import { Button } from '../../ui/Button';
import { Focusable } from '../../ui/Focusable';
import { useI18n } from '../../ui/i18n';
import { Icon } from '../../ui/Icon';
import { Screen } from '../../ui/Screen';
import { SearchField } from '../../ui/SearchField';
import { Text } from '../../ui/Text';
import { radius, tv } from '../../ui/tokens';
import { setBackStep, whenEnteredSideways } from '../../ui/lastKey';
import { usePendingCategory } from '../../ui/pendingOpen';
import { useOpenRight, useSectionEntry } from '../../ui/useOpenRight';
import { useWideLayout } from '../../ui/useWideLayout';
import { themed, useColors } from '../../ui/theme';

/** Remembered while the app runs, so coming back to Live TV opens the same list. */
let lastCategory: string | null = null;

export default function LiveScreen() {
  const colors = useColors();
  const styles = useStyles();
  // Opening Live TV: a fresh look at whether another device uses the account (src/live/accountBusy.ts).
  useEffect(() => void checkAccountBusy(), []);
  const { t } = useI18n();
  const state = usePlaylists();
  const playlist = activePlaylist(state);
  const wide = useWideLayout();

  if (!state.ready) return null;
  if (!playlist) {
    return (
      <Screen title={t('nav.live')}>
        <Text size={15} color={colors.textSoft}>{t('live.noPlaylist')}</Text>
        <View style={styles.inlineButton}>
          <Button variant="primary" icon="plus" label={t('playlist.add')} onPress={() => router.push('/playlists/add')} />
        </View>
      </Screen>
    );
  }
  return wide ? <WideLive playlist={playlist} /> : <PhoneLive playlist={playlist} />;
}

/** Shared state: selected list, search text, channels. */
function useLiveScreen(playlist: Playlist) {
  const categories = useLiveCategories(playlist);
  const [chosen, setChosen] = useState<string | null>(lastCategory);
  const [query, setQuery] = useState('');
  const debouncedQuery = useDebounced(query, 250);
  // The chosen list, or a sensible default when nothing (or a since-removed category) is chosen.
  const selected = categories ? (chosen && categories.some((c) => c.id === chosen) ? chosen : defaultCategory(categories)) : null;

  const select = (id: string) => {
    lastCategory = id;
    setChosen(id);
    setQuery('');
  };
  usePendingCategory('live', select);
  const channels = useChannels(playlist, selected, debouncedQuery);
  const category = categories?.find((c) => c.id === selected) ?? null;
  const open = (channel: Channel) => livePlayer.open(playlist.id, channels ?? [channel], channel);
  return { categories, selected, select, query, setQuery, debouncedQuery, channels, category, open };
}

function emptyText(t: ReturnType<typeof useI18n>['t'], selected: string | null, query: string): string {
  if (query.trim()) return t('live.noResults', { query: query.trim() });
  if (selected === FAVORITES) return t('live.noFavorites');
  if (selected === RECENT) return t('live.noRecent');
  return t('live.noChannels');
}

/** The list a category's channels can be removed from: Favorites and Recent only. */
function editableList(selected: string | null): ChannelList | null {
  return selected === FAVORITES ? 'favorites' : selected === RECENT ? 'recents' : null;
}

/** A provider category or Favorites with at least two channels can be reordered (All and Recent can't). */
function canReorder(live: ReturnType<typeof useLiveScreen>): boolean {
  const id = live.selected;
  return id !== null && (id === FAVORITES || !isVirtual(id)) && (live.category?.count ?? 0) > 1;
}

const openReorder = (id: string) => router.push({ pathname: '/live/order', params: { category: id } });

/** Where the TV layout moves the remote after each step (the phone needs none). */
interface RemoveFocus {
  afterRemove?: (index: number) => void;
  afterUndo?: (channelId: string) => void;
  afterClear?: () => void;
  /** "Removed · Undo" ran out on its own. */
  undoExpired?: () => void;
}

/**
 * Remove mode (Favorites / Recent): OK or a tap on a channel removes it, with Undo for a few seconds.
 * Tied to the category it started in, so choosing another category leaves it.
 */
function useRemoveMode(playlist: Playlist, live: ReturnType<typeof useLiveScreen>, focus: RemoveFocus = {}) {
  const list = editableList(live.selected);
  const [editingIn, setEditingIn] = useState<string | null>(null);
  const editing = list !== null && editingIn === live.selected;
  const [confirmClear, setConfirmClear] = useState(false);
  const undoBar = useUndoRemove(() => focus.undoExpired?.());

  const start = () => {
    live.setQuery('');
    undoBar.clear();
    setEditingIn(live.selected);
  };
  const stop = () => {
    undoBar.clear();
    setEditingIn(null);
  };
  const remove = async (channel: Channel) => {
    if (!list) return;
    focus.afterRemove?.(Math.max(0, live.channels?.findIndex((c) => c.id === channel.id) ?? 0));
    const removed = await removeFromList(list, playlist.id, channel.id);
    if (removed) undoBar.show(removed, channel.name);
  };
  const undo = async () => {
    const restored = await undoBar.undo();
    if (restored) focus.afterUndo?.(restored.channelId);
  };
  const clearAll = () => {
    setConfirmClear(false);
    undoBar.clear();
    if (!list) return;
    focus.afterClear?.();
    void clearList(list, playlist.id);
  };
  /** Something to remove: shows the Remove button. */
  const canStart = list !== null && !!live.category?.count;
  return { editing, canStart, start, stop, remove, undo, clearAll, confirmClear, setConfirmClear, removedName: undoBar.last?.name ?? null };
}


// ---------------------------------------------------------------- TV / desktop

/**
 * Three columns: categories, channels, preview. Moving only moves the focus (the pane shows what is on);
 * OK opens a category, OK on a channel plays it in the preview, OK on the playing channel goes full screen.
 * ▶ from a channel goes into the preview: its picture and the programmes around now.
 */
function WideLive({ playlist }: { playlist: Playlist }) {
  const colors = useColors();
  const styles = useStyles();
  const { t } = useI18n();
  const live = useLiveScreen(playlist);
  const session = useLiveSession();
  const [focused, setFocused] = useState<Channel | null>(null);
  const [preview, setPreview] = useState<Channel | null>(null);
  // Virtualized items sit in absolute wrappers, so they need a real width, not '100%'.
  const [categoryWidth, setCategoryWidth] = useState(0);
  const [channelWidth, setChannelWidth] = useState(0);

  const choose = (channel: Channel) => {
    if (preview?.id === channel.id) live.open(channel);
    else setPreview(channel);
  };
  const shown = preview ?? focused;

  // Coming into a column sideways lands on the selected category / the channel you were on, not on
  // the first category or the search box above the channels (▲ from the list still reaches it).
  const categoryList = useRef<SpatialNavigationVirtualizedListRef>(null);
  const toSelectedCategory = () => {
    const index = live.categories?.findIndex((c) => c.id === live.selected) ?? -1;
    if (index < 0 || !categoryList.current) return false;
    categoryList.current.focus(index);
    return true;
  };
  useSectionEntry('live', toSelectedCategory);
  const channelList = useRef<SpatialNavigationVirtualizedListRef>(null);
  const lastChannel = useRef<string | null>(null);
  const toLastChannel = () => {
    if (live.channels?.length) channelList.current?.focus(Math.max(0, live.channels.findIndex((c) => c.id === lastChannel.current)));
  };
  // OK on a category opens it and moves into its channels (the first one) once they are loaded.
  const openRight = useOpenRight(live.channels);
  const openCategory = (id: string) => {
    lastChannel.current = null;
    live.select(id);
    openRight();
  };

  // Remove mode: the remote moves to the row that took a removed channel's place (the last one at the
  // end, Done when empty), after Undo to the channel that came back.
  const focusAfter = useRef<{ index: number } | { id: string } | null>(null);
  const undoFocused = useRef(false);
  const editRef = useRef<SpatialNavigationNodeRef>(null);
  const doneRef = useRef<SpatialNavigationNodeRef>(null);
  const edit = useRemoveMode(playlist, live, {
    afterRemove: (index) => (focusAfter.current = { index }),
    afterUndo: (id) => (focusAfter.current = { id }),
    afterClear: () => (focusAfter.current = { index: 0 }),
    // Ran out under the remote: back to the list.
    undoExpired: () => {
      if (!undoFocused.current) return;
      undoFocused.current = false;
      if (live.channels?.length) channelList.current?.focus(Math.max(0, live.channels.findIndex((c) => c.id === lastChannel.current)));
      else doneRef.current?.focus();
    },
  });
  const editing = edit.editing;
  useEffect(() => {
    const target = focusAfter.current;
    if (target === null || !live.channels) return;
    focusAfter.current = null;
    const index = 'id' in target ? Math.max(0, live.channels.findIndex((c) => c.id === target.id)) : target.index;
    if (live.channels.length) channelList.current?.focus(Math.min(index, live.channels.length - 1));
    else doneRef.current?.focus();
  }, [live.channels]);
  // Entering puts the remote on Done, leaving on Remove (the button pressed just went away).
  const entered = useRef(false);
  useEffect(() => {
    if (editing) doneRef.current?.focus();
    else if (entered.current) editRef.current?.focus();
    entered.current = editing;
  }, [editing]);

  return (
    <SpatialNavigationView direction="horizontal" style={styles.wide}>
      {/* Categories */}
      <SpatialNavigationView direction="vertical" style={styles.categories}>
        <Text weight="bold" size={tv.title} style={styles.title}>{t('nav.live')}</Text>
        {/* Always mounted, so the list keeps its place before the button for the remote. */}
        <SpatialNavigationView direction="vertical" style={styles.listFill}>
          <View style={styles.flex} onLayout={(e) => setCategoryWidth(e.nativeEvent.layout.width)}>
            {live.categories && categoryWidth > 0 ? (
              <SpatialNavigationVirtualizedList
                ref={categoryList}
                data={live.categories}
                itemSize={CATEGORY_ITEM}
                orientation="vertical"
                scrollBehavior="stick-to-start"
                additionalItemsRendered={6}
                renderItem={({ item }: { item: CategoryItem }) => (
                  <DefaultFocus enable={item.id === live.selected}>
                    <Focusable
                      accessibilityLabel={item.name}
                      onFocus={() => {
                        if (item.id !== live.selected) whenEnteredSideways(toSelectedCategory);
                      }}
                      onSelect={() => openCategory(item.id)}
                      style={{ width: categoryWidth }}
                    >
                      {({ isFocused }) => <CategoryRow name={item.name} count={item.count} icon={categoryIcon(item.id)} selected={item.id === live.selected} focused={isFocused} />}
                    </Focusable>
                  </DefaultFocus>
                )}
              />
            ) : null}
          </View>
        </SpatialNavigationView>
        <View style={styles.editButton}>
          <Button compact icon="edit" label={t('live.editCategories')} onPress={() => router.push('/live/categories')} onFocus={() => whenEnteredSideways(toSelectedCategory)} />
        </View>
      </SpatialNavigationView>

      {/* Channels */}
      <SpatialNavigationView direction="vertical" style={styles.channels}>
        <View style={styles.channelsHead}>
          <Text weight="semibold" size={tv.heading} numberOfLines={1} style={styles.flex}>{live.category?.name ?? ''}</Text>
          {live.channels ? <Text size={11} color={colors.textFaint}>{live.channels.length}</Text> : null}
        </View>
        {/* Own keys: the two rows are new elements (the remote order registers afresh; Edit's element isn't reused as Clear all). */}
        {editing ? (
          <>
            <SpatialNavigationView key="editing" direction="horizontal" style={styles.editRow}>
              <Button compact variant="primary" icon="check" label={t('common.done')} focusRef={doneRef} onPress={edit.stop} onFocus={() => setBackStep(edit.stop)} />
              <Button compact icon="trash" label={t('live.clearAll')} disabled={!live.channels?.length} onPress={() => edit.setConfirmClear(true)} onFocus={() => setBackStep(edit.stop)} />
            </SpatialNavigationView>
            {/* Right above the list, so ▲ from the first channel reaches Undo. */}
            <UndoBar
              removedName={edit.removedName}
              hint={t('live.editHint')}
              onUndo={() => {
                undoFocused.current = false;
                void edit.undo();
              }}
              onFocus={() => {
                undoFocused.current = true;
                setBackStep(edit.stop);
              }}
              onBlur={() => (undoFocused.current = false)}
            />
          </>
        ) : (
          <SpatialNavigationView key="search" direction="horizontal" style={styles.editRow}>
            <View style={styles.flex}>
              <SearchField
                value={live.query}
                onChangeText={live.setQuery}
                placeholder={t('live.search', { category: live.category?.name ?? '' })}
                onFocus={() => {
                  setBackStep(toSelectedCategory);
                  whenEnteredSideways(toLastChannel);
                }}
              />
            </View>
            {canReorder(live) ? (
              <Button compact icon="list" label={t('live.reorder')} onPress={() => openReorder(live.selected!)} onFocus={() => setBackStep(toSelectedCategory)} />
            ) : null}
            {edit.canStart ? (
              <Button compact icon="trash" label={t('live.removeMode')} focusRef={editRef} onPress={edit.start} onFocus={() => setBackStep(toSelectedCategory)} />
            ) : null}
          </SpatialNavigationView>
        )}
        <View style={styles.listFill} onLayout={(e) => setChannelWidth(e.nativeEvent.layout.width)}>
          {live.channels === null || channelWidth === 0 ? (
            <Text size={13} color={colors.textMuted}>{t('live.loading')}</Text>
          ) : live.channels.length === 0 ? (
            <Text size={13} color={colors.textMuted} style={styles.empty}>{emptyText(t, live.selected, live.debouncedQuery)}</Text>
          ) : (
            <SpatialNavigationVirtualizedList
              ref={channelList}
              key={`${live.selected}|${live.debouncedQuery}|${editing}`}
              data={live.channels}
              itemSize={ROW_HEIGHT + ROW_GAP}
              orientation="vertical"
              scrollBehavior="stick-to-start"
              additionalItemsRendered={4}
              renderItem={({ item }: { item: Channel }) => (
                <Focusable accessibilityLabel={editing ? t('live.removeChannel', { name: item.name }) : item.name} onSelect={() => (editing ? void edit.remove(item) : choose(item))} onFocus={() => {
                    lastChannel.current = item.id;
                    setBackStep(editing ? edit.stop : toSelectedCategory);
                    setFocused(item);
                  }}
                  style={{ width: channelWidth }}
                >
                  {({ isFocused }) => <ChannelRow channel={item} playlist={playlist} focused={isFocused} active={preview?.id === item.id} removable={editing} />}
                </Focusable>
              )}
            />
          )}
        </View>
      </SpatialNavigationView>

      {/* Preview */}
      <PreviewPane
        playlist={playlist}
        channel={shown}
        playing={!session && preview !== null && shown?.id === preview.id}
        onChoose={choose}
        onPlayHere={setPreview}
        onWatchLive={live.open}
        onReplay={(channel, programme, from) => livePlayer.openReplay(playlist.id, live.channels ?? [channel], channel, programme, from)}
        onBack={toLastChannel}
      />

      {edit.confirmClear ? <ClearAllDialog listName={live.category?.name ?? ''} onCancel={() => edit.setConfirmClear(false)} onClear={edit.clearAll} /> : null}
    </SpatialNavigationView>
  );
}

function categoryIcon(id: string) {
  return id === FAVORITES ? 'star' : id === RECENT ? 'catchup' : null;
}

// ---------------------------------------------------------------- phone

function PhoneLive({ playlist }: { playlist: Playlist }) {
  const colors = useColors();
  const styles = useStyles();
  const { t } = useI18n();
  const insets = useSafeAreaInsets();
  const live = useLiveScreen(playlist);
  const edit = useRemoveMode(playlist, live);

  return (
    <View style={[styles.phone, { paddingTop: insets.top + 12 }]}>
      <View style={styles.phoneHead}>
        <Text weight="bold" size={30} style={[styles.title, styles.flex]}>{t('nav.live')}</Text>
        {canReorder(live) && !edit.editing ? (
          <Pressable accessibilityLabel={t('live.reorder')} onPress={() => openReorder(live.selected!)} hitSlop={10} style={styles.headIcon}>
            <Icon name="list" size={20} color={colors.textMuted} />
          </Pressable>
        ) : null}
        {edit.canStart && !edit.editing ? (
          <Pressable accessibilityLabel={t('live.removeMode')} onPress={edit.start} hitSlop={10} style={styles.headIcon}>
            <Icon name="trash" size={20} color={colors.textMuted} />
          </Pressable>
        ) : null}
        <Pressable accessibilityLabel={t('live.editCategories')} onPress={() => router.push('/live/categories')} hitSlop={10}>
          <Icon name="edit" size={20} color={colors.textMuted} />
        </Pressable>
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.chipsScroll} contentContainerStyle={styles.chips}>
        {live.categories?.map((c) => {
          const on = c.id === live.selected;
          return (
            <Pressable key={c.id} onPress={() => live.select(c.id)} style={[styles.chip, on && styles.chipOn]}>
              <Text weight={on ? 'semibold' : 'medium'} size={14} color={on ? colors.text : colors.textSoft}>{c.name}</Text>
            </Pressable>
          );
        })}
      </ScrollView>
      {edit.editing ? (
        <View style={styles.phoneEdit}>
          <View style={styles.editRow}>
            <Button compact variant="primary" icon="check" label={t('common.done')} onPress={edit.stop} />
            <Button compact icon="trash" label={t('live.clearAll')} disabled={!live.channels?.length} onPress={() => edit.setConfirmClear(true)} />
          </View>
          <UndoBar removedName={edit.removedName} hint={t('live.editHintTouch')} onUndo={() => void edit.undo()} />
        </View>
      ) : (
        <View style={styles.phoneSearch}>
          <SearchField value={live.query} onChangeText={live.setQuery} placeholder={t('live.search', { category: live.category?.name ?? '' })} />
        </View>
      )}
      {live.channels && live.channels.length === 0 ? (
        <Text size={14} color={colors.textMuted} style={styles.phoneEmpty}>{emptyText(t, live.selected, live.debouncedQuery)}</Text>
      ) : (
        <FlatList
          data={live.channels ?? []}
          keyExtractor={(c) => c.id}
          contentContainerStyle={styles.phoneList}
          keyboardShouldPersistTaps="handled"
          renderItem={({ item }) => (
            <Pressable
              onPress={() => (edit.editing ? void edit.remove(item) : live.open(item))}
              // A long press in Favorites / Recent starts remove mode (touch only: on TV a held OK is Plum).
              onLongPress={edit.canStart && !edit.editing ? edit.start : undefined}
              accessibilityLabel={edit.editing ? t('live.removeChannel', { name: item.name }) : item.name}
            >
              <ChannelRow channel={item} playlist={playlist} focused={false} removable={edit.editing} />
            </Pressable>
          )}
          getItemLayout={(_, index) => ({ length: ROW_HEIGHT + ROW_GAP, offset: (ROW_HEIGHT + ROW_GAP) * index, index })}
          ItemSeparatorComponent={() => <View style={{ height: ROW_GAP }} />}
        />
      )}
      {edit.confirmClear ? <ClearAllDialog listName={live.category?.name ?? ''} onCancel={() => edit.setConfirmClear(false)} onClear={edit.clearAll} /> : null}
    </View>
  );
}

const useStyles = themed((colors) => ({
  flex: { flex: 1 },
  title: { letterSpacing: -1 },
  inlineButton: { flexDirection: 'row' },
  wide: { flex: 1, flexDirection: 'row', gap: tv.gap, paddingHorizontal: tv.padX, paddingTop: tv.padTop, paddingBottom: tv.padBottom, backgroundColor: colors.bg },
  categories: { flexBasis: tv.side, flexShrink: 1, minWidth: tv.sideMin, gap: 10 },
  listFill: { flex: 1, minHeight: 0, overflow: 'hidden' },
  editButton: { paddingTop: 8, flexDirection: 'row' },
  editRow: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 40 },
  // Channels and the preview share the space 0.9 : 1 (the preview gets a bit more).
  channels: { flexGrow: 0.9, flexShrink: 1, flexBasis: 0, minWidth: tv.listMin, gap: 8, paddingTop: 2 },
  channelsHead: { height: 26, flexDirection: 'row', alignItems: 'center', gap: 8 },
  empty: { lineHeight: 20, maxWidth: 420 },
  phone: { flex: 1, backgroundColor: colors.bg },
  phoneHead: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 20 },
  chipsScroll: { flexGrow: 0, flexShrink: 0, marginTop: 12 },
  chips: { gap: 8, paddingHorizontal: 20 },
  chip: { height: 36, paddingHorizontal: 14, justifyContent: 'center', borderRadius: radius.pill, backgroundColor: colors.glassStrong },
  chipOn: { backgroundColor: colors.accent },
  phoneSearch: { paddingHorizontal: 20, paddingTop: 12, paddingBottom: 12 },
  phoneEdit: { paddingHorizontal: 20, paddingTop: 12, paddingBottom: 4 },
  headIcon: { marginRight: 18 },
  phoneEmpty: { paddingHorizontal: 20, lineHeight: 20 },
  phoneList: { paddingHorizontal: 20, paddingBottom: 24 },
}));
