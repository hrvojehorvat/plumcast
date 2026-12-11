import { useCallback, useRef, useState, type ReactNode } from 'react';
import { Platform, Pressable, StyleSheet, View, type GestureResponderEvent, type ViewStyle } from 'react-native';
import { getPrefs, setPrefs } from '../data/prefs';
import { Icon, type IconName } from '../ui/Icon';
import { Text } from '../ui/Text';
import { colors, radius } from '../ui/tokens';
import { qualityLabel, type QualityLabel } from '../core/quality';
import type { SleepTimer } from '../core/sleepTimer';
import { moveAcrossLines, type ButtonRect } from './barNav';
import { showFullscreenButton, toggleFullscreen } from './fullscreen';
import { trackFraction } from './seek';
import { sleepUi } from './sleep';

/** `short`: shown next to the icon where the label is hidden (phones). `longPress`: a held tap / click. */
export type Action = { key: string; icon: IconName; label: string; run: () => void; filled?: boolean; short?: string; longPress?: () => void };

/** Step of the −/+ buttons in minutes. Shared by movies and replays, kept until the app closes. */
let seekMinutes: 1 | 10 = 10;

/**
 * The −/+ buttons: a tap moves `seekMinutes`, holding either one (finger / mouse) switches both between
 * 10 min and 1 min. `jump` gets the move in ms.
 */
export function useSeekActions(jump: (deltaMs: number) => void, t: (key: 'player.back10' | 'player.forward10' | 'player.back1' | 'player.forward1') => string): Action[] {
  const [minutes, setMinutes] = useState(seekMinutes);
  const toggle = () => {
    seekMinutes = seekMinutes === 10 ? 1 : 10;
    setMinutes(seekMinutes);
  };
  const ms = minutes * 60_000;
  const short = String(minutes);
  return [
    { key: 'back', icon: 'rewind', label: t(minutes === 10 ? 'player.back10' : 'player.back1'), short, run: () => jump(-ms), longPress: toggle },
    { key: 'fwd', icon: 'forward', label: t(minutes === 10 ? 'player.forward10' : 'player.forward1'), short, run: () => jump(ms), longPress: toggle },
  ];
}

/**
 * Show / hide the playback stats corner (the same switch as Settings → Playback stats, so it stays for the
 * next video). Last before Close in the button row: reachable with ◀/▶, out of the way. Android only: the
 * browser player has no stats. Pass the current setting (usePrefs) so the label follows it.
 */
/** The player's Show/Hide stats button; `which` = the stats of that player (live TV or movies). */
export function statsActions(on: boolean, t: (key: 'player.showStats' | 'player.hideStats') => string, which: 'playbackStats' | 'liveStats' = 'playbackStats'): Action[] {
  if (Platform.OS === 'web') return [];
  return [{ key: 'stats', icon: 'stats', filled: false, label: t(on ? 'player.hideStats' : 'player.showStats'), run: () => void setPrefs({ [which]: !getPrefs()[which] }) }];
}

/**
 * The player's Sleep timer button (spec .ai/specs/sleep-timer.md): opens the sleep picker. While a timer runs
 * the moon is filled and the label says how many minutes are left (as of this render; the panel redraws on
 * every key, so a slightly old label is fine).
 */
export function sleepAction(timer: SleepTimer | null, t: (key: 'sleep.button' | 'sleep.buttonOn', params?: Record<string, number>) => string): Action {
  const left = timer ? Math.max(1, Math.ceil((timer.endsAt - Date.now()) / 60_000)) : 0;
  return { key: 'sleep', icon: 'moon', filled: !!timer, label: timer ? t('sleep.buttonOn', { n: left }) : t('sleep.button'), run: () => sleepUi.open() };
}

/** iPhone in the browser only: put the picture into iOS's own full-screen player (src/player/fullscreen.web.ts). */
export function fullscreenActions(t: (key: 'player.fullscreen') => string): Action[] {
  return showFullscreenButton() ? [{ key: 'fullscreen', icon: 'fullscreen', label: t('player.fullscreen'), run: toggleFullscreen }] : [];
}

/**
 * The progress line of a replay / movie, draggable with a finger or the mouse: `onScrub` while it moves (show the
 * target), `onScrubEnd` when let go (jump there; a tap jumps at once), `onCancel` when the system takes the touch
 * away. Values are 0..1 of the track. The touch area is taller than the thin line; the line's children ignore
 * touches so positions always count from the track's left edge. In the browser `touch-action: none` keeps Safari
 * from scrolling or zooming the page instead of dragging. `disabled` (no length known): just the line.
 */
export function SeekTrack({ focused, disabled, onScrub, onScrubEnd, onCancel, children }: {
  focused: boolean;
  disabled?: boolean;
  onScrub: (fraction: number) => void;
  onScrubEnd: (fraction: number) => void;
  onCancel: () => void;
  children: ReactNode;
}) {
  const width = useRef(0);
  const left = useRef(0);
  const at = (e: GestureResponderEvent) => trackFraction(e.nativeEvent.pageX - left.current, width.current);
  const line = (
    <View pointerEvents="none" style={[playerStyles.seekLine, focused && playerStyles.trackFocused]}>
      {children}
    </View>
  );
  if (disabled) return <View style={playerStyles.seekArea}>{line}</View>;
  return (
    <View
      style={[playerStyles.seekArea, Platform.OS === 'web' && webDrag]}
      onLayout={(e) => (width.current = e.nativeEvent.layout.width)}
      onStartShouldSetResponder={() => true}
      onMoveShouldSetResponder={() => true}
      onResponderTerminationRequest={() => false}
      onResponderGrant={(e) => {
        left.current = e.nativeEvent.pageX - e.nativeEvent.locationX;
        onScrub(at(e));
      }}
      onResponderMove={(e) => onScrub(at(e))}
      onResponderRelease={(e) => onScrubEnd(at(e))}
      onResponderTerminate={onCancel}
    >
      {line}
    </View>
  );
}

// Browser-only styles (react-native-web passes them on to the element).
const webDrag = { touchAction: 'none', cursor: 'pointer', userSelect: 'none' } as unknown as ViewStyle;

/**
 * The row of buttons in the player panel. The remote moves `highlight`; touch and mouse press directly.
 * `onButtonLayout` reports where each button sits, for ▲▼ when the row wraps (see barNav.ts).
 */
/**
 * The playing picture's quality label for the info panel. Pass `onSize` to <Video>; the label belongs to
 * `stream` (the player's URL + attempt), so a new channel or retry shows nothing until its size is known.
 */
export function useQuality(stream: string): { quality: QualityLabel | null; onSize: (width: number, height: number) => void } {
  const [seen, setSeen] = useState<{ stream: string; label: QualityLabel | null } | null>(null);
  const onSize = useCallback(
    (width: number, height: number) => {
      const label = qualityLabel(width, height);
      setSeen((s) => (s?.stream === stream && s.label === label ? s : { stream, label }));
    },
    [stream],
  );
  return { quality: seen?.stream === stream ? seen.label : null, onSize };
}

/** Browser: holding a button must not select text or open Safari's callout menu. */
const noCallout = { userSelect: 'none', WebkitUserSelect: 'none', WebkitTouchCallout: 'none' } as unknown as ViewStyle;

/** "4K" / "FHD" / "HD" / "SD" next to the title; nothing while unknown. */
export function QualityBadge({ quality }: { quality: QualityLabel | null }) {
  if (!quality) return null;
  return (
    <View style={playerStyles.quality} accessibilityLabel={quality}>
      <Text weight="semibold" size={12} color={colors.text}>{quality}</Text>
    </View>
  );
}

export function ActionBar({
  actions,
  highlight,
  onRun,
  onButtonLayout,
}: {
  actions: Action[];
  highlight: number;
  onRun: (action: Action) => void;
  onButtonLayout?: (index: number, rect: ButtonRect) => void;
}) {
  return (
    <View style={playerStyles.actions}>
      {actions.map((a, i) => (
        <Pressable
          key={a.key}
          accessibilityLabel={a.label}
          focusable={false}
          onPress={() => onRun(a)}
          onLongPress={a.longPress ? () => onRun({ ...a, run: a.longPress! }) : undefined}
          onLayout={onButtonLayout ? (e) => onButtonLayout(i, e.nativeEvent.layout) : undefined}
          style={[playerStyles.action, i === highlight && playerStyles.actionFocused, a.longPress && Platform.OS === 'web' && noCallout]}
        >
          <Icon name={a.icon} size={20} color={i === highlight ? colors.text : colors.textSoft} filled={a.filled} />
          {i === highlight || Platform.isTV || Platform.OS === 'web' ? (
            <Text size={13} weight="medium" selectable={false}>{a.label}</Text>
          ) : a.short ? (
            <Text size={12} weight="medium" color={colors.textSoft}>{a.short}</Text>
          ) : null}
        </Pressable>
      ))}
    </View>
  );
}

/**
 * A message in the middle of the player with its own buttons. On the remote they come before
 * the action bar in one ◀/▶ row; `highlight` is the highlighted button here (-1 = none).
 */
export function ErrorCard({
  title,
  hint,
  actions = [],
  highlight = -1,
  onRun,
  icon = 'alert',
}: {
  title: string;
  hint: string;
  actions?: Action[];
  highlight?: number;
  onRun?: (action: Action) => void;
  /** 'alert' (red) for problems; anything else is drawn in the accent colour. */
  icon?: IconName;
}) {
  return (
    <View style={playerStyles.center} pointerEvents="box-none">
      <View style={playerStyles.errorCard}>
        <Icon name={icon} size={28} color={icon === 'alert' ? '#ff8787' : colors.accentLight} />
        <Text weight="semibold" size={18} style={playerStyles.centerText}>{title}</Text>
        <Text size={14} color={colors.textMuted} style={playerStyles.centerText}>{hint}</Text>
        {actions.length ? (
          <View style={playerStyles.cardActions}>
            {actions.map((a, i) => (
              <Pressable
                key={a.key}
                accessibilityLabel={a.label}
                focusable={false}
                onPress={() => onRun?.(a)}
                style={[playerStyles.action, i === highlight && playerStyles.actionFocused, i === 0 && playerStyles.cardPrimary]}
              >
                <Icon name={a.icon} size={20} color={colors.text} />
                <Text size={14} weight="semibold">{a.label}</Text>
              </Pressable>
            ))}
          </View>
        ) : null}
      </View>
    </View>
  );
}

/**
 * The card's buttons and the action bar as one row for the remote. Returns which button is
 * highlighted in each; with a card on screen something is always highlighted (its first button).
 */
export function splitHighlight(highlight: number, cardCount: number): { effective: number; card: number; bar: number } {
  const effective = cardCount > 0 && highlight === -1 ? 0 : highlight;
  return { effective, card: effective < cardCount ? effective : -1, bar: effective >= cardCount ? effective - cardCount : -1 };
}

/**
 * ▲▼ in the movie and replay players: card buttons (if any) above the action bar, whose buttons may wrap
 * onto several lines. Returns the new highlight; -1 = out of the bar (▲ from its top line).
 */
export function moveVertical(highlight: number, cardCount: number, rects: readonly (ButtonRect | undefined)[], direction: 'up' | 'down'): number {
  const { effective } = splitHighlight(highlight, cardCount);
  if (effective === -1) return cardCount;
  if (effective < cardCount) return direction === 'down' ? cardCount : effective;
  const next = moveAcrossLines(rects, effective - cardCount, direction);
  if (next !== null) return cardCount + next;
  if (direction === 'down') return effective;
  return cardCount ? 0 : -1;
}

/** Moves the remote highlight through the action bar; -1 = none. */
export function moveHighlight(current: number, direction: 'left' | 'right', count: number): number {
  if (current === -1) return direction === 'right' ? 0 : count - 1;
  return Math.max(0, Math.min(count - 1, current + (direction === 'right' ? 1 : -1)));
}

export const playerStyles = StyleSheet.create({
  root: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: '#000', zIndex: 100 },
  flex: { flex: 1 },
  center: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' },
  centerText: { textAlign: 'center', lineHeight: 20 },
  errorCard: {
    maxWidth: 480,
    margin: 24,
    padding: 24,
    gap: 10,
    alignItems: 'center',
    borderRadius: radius.lg,
    backgroundColor: 'rgba(18,15,26,0.92)',
    borderWidth: 1,
    borderColor: colors.border,
  },
  bubble: {
    position: 'absolute',
    top: 32,
    right: 40,
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: radius.md,
    backgroundColor: 'rgba(12,10,18,0.85)',
  },
  panel: { position: 'absolute', left: 0, right: 0, bottom: 0, padding: 24 },
  panelInner: {
    alignSelf: 'center',
    width: '100%',
    maxWidth: 1100,
    padding: 20,
    gap: 10,
    borderRadius: radius.lg,
    backgroundColor: 'rgba(12,10,18,0.88)',
    borderWidth: 1,
    borderColor: colors.border,
  },
  channelLine: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  logo: { width: 56, height: 36 },
  programme: { gap: 6 },
  timeRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  track: { flex: 1, height: 4, borderRadius: 2, backgroundColor: colors.glassStrong, overflow: 'hidden' },
  fill: { height: 4, backgroundColor: colors.accent },
  // The progress line as a row the remote can be on (◀▶ seek there): room for the focus ring without the row moving.
  timeline: { marginHorizontal: -8, paddingHorizontal: 8, paddingVertical: 6, borderRadius: 12, borderWidth: 2, borderColor: 'transparent' },
  timelineFocused: { borderColor: colors.focusRing, backgroundColor: colors.accentSoft },
  trackFocused: { height: 8, borderRadius: 4 },
  // SeekTrack: a 4 px line inside a taller touch area; the negative margin keeps the row's height as before.
  seekArea: { flex: 1, justifyContent: 'center', paddingVertical: 12, marginVertical: -12 },
  seekLine: { height: 4, borderRadius: 2, backgroundColor: colors.glassStrong, overflow: 'hidden' },
  fillFocused: { height: 8 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 4 },
  action: {
    height: 42,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderRadius: radius.pill,
    borderWidth: 2,
    borderColor: 'transparent',
    backgroundColor: colors.glassStrong,
  },
  actionFocused: { borderColor: colors.focusRing, backgroundColor: colors.accentSoft },
  cardActions: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 10, marginTop: 8 },
  cardPrimary: { backgroundColor: colors.accent },
  quality: { paddingHorizontal: 7, paddingVertical: 2, borderRadius: radius.sm, borderWidth: 1, borderColor: colors.textMuted },
  badge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: radius.sm, backgroundColor: colors.accent },
});
