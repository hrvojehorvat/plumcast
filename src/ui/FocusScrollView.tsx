import type { ReactNode } from 'react';
import { ScrollView, type ViewStyle } from 'react-native';
import { SpatialNavigationScrollView } from 'react-tv-space-navigation';
import { remoteOnly } from './useWideLayout';

type Props = {
  horizontal?: boolean;
  offsetFromStart?: number;
  style?: ViewStyle;
  contentContainerStyle?: ViewStyle;
  children: ReactNode;
};

/**
 * Scroll view for pages and rows. On TV it follows the remote focus; the library's version
 * hard-codes `scrollEnabled={false}`, so phones and browsers get a plain scroll view that
 * fingers, the mouse wheel and the trackpad can move.
 */
export function FocusScrollView({ horizontal, offsetFromStart, style, contentContainerStyle, children }: Props) {
  if (remoteOnly) {
    return (
      <SpatialNavigationScrollView
        horizontal={horizontal}
        useNativeScroll
        offsetFromStart={offsetFromStart}
        style={style}
        contentContainerStyle={contentContainerStyle}
      >
        {children}
      </SpatialNavigationScrollView>
    );
  }
  return (
    <ScrollView
      horizontal={horizontal}
      showsHorizontalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      style={style}
      contentContainerStyle={contentContainerStyle}
    >
      {children}
    </ScrollView>
  );
}
