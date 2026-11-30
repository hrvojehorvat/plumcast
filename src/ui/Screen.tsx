import type { ReactNode } from 'react';
import { View, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { SpatialNavigationScrollView, SpatialNavigationView } from 'react-tv-space-navigation';
import { Text } from './Text';
import { tv } from './tokens';
import { useWideLayout } from './useWideLayout';
import { themed } from './theme';

/**
 * Page frame with the big tight headline from the mockups. The body is a vertical focus
 * column (D-pad down moves through it) inside a scroll view that follows the focus.
 */
export function Screen({ title, aside, children }: { title: string; aside?: ReactNode; children?: ReactNode }) {
  const styles = useStyles();
  const wide = useWideLayout();
  const insets = useSafeAreaInsets();
  const heading = (
    <Text weight="bold" size={wide ? tv.title + 4 : 30} style={styles.title} accessibilityRole="header">
      {title}
    </Text>
  );
  return (
    <SpatialNavigationScrollView
      useNativeScroll
      offsetFromStart={120}
      style={styles.root}
      contentContainerStyle={wide ? styles.wide : { ...styles.narrow, paddingTop: insets.top + 16 }}
    >
      {aside === undefined ? (
        <>
          {heading}
          <SpatialNavigationView direction="vertical" style={styles.body}>
            {children}
          </SpatialNavigationView>
        </>
      ) : (
        // Small things right of the headline (Home's update and account pills). They can hold a button, so the
        // headline row joins the page's focus column: ▲ from the first row reaches it.
        <SpatialNavigationView direction="vertical">
          <SpatialNavigationView direction="horizontal" style={styles.head}>
            {heading}
            <View style={styles.aside}>{aside}</View>
          </SpatialNavigationView>
          <SpatialNavigationView direction="vertical" style={styles.body}>
            {children}
          </SpatialNavigationView>
        </SpatialNavigationView>
      )}
    </SpatialNavigationScrollView>
  );
}

/** A horizontal focus row (buttons side by side). */
export function Row({ children, style }: { children: ReactNode; style?: ViewStyle }) {
  const styles = useStyles();
  return (
    <SpatialNavigationView direction="horizontal" style={{ ...styles.row, ...style }}>
      {children}
    </SpatialNavigationView>
  );
}

/** Glass card. */
export function Card({ children, style }: { children: ReactNode; style?: ViewStyle }) {
  const styles = useStyles();
  return <View style={[styles.card, style]}>{children}</View>;
}

const useStyles = themed((colors) => ({
  root: { flex: 1, backgroundColor: colors.bg },
  wide: { paddingHorizontal: tv.padX + 8, paddingTop: tv.padTop, paddingBottom: 32 },
  narrow: { paddingHorizontal: 20, paddingBottom: 24 },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  aside: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  title: { letterSpacing: -1, flexShrink: 1 },
  body: { marginTop: 16, gap: 16 },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  card: {
    maxWidth: 640,
    padding: 20,
    gap: 12,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.glass,
  },
}));
