import { createContext, createElement, useContext, type ReactNode } from 'react';
import { StyleSheet, useColorScheme } from 'react-native';
import { usePrefs } from '../data/prefs';
import { darkColors, lightColors, paletteFor, type Palette } from './tokens';

/**
 * Light and dark mode (Settings → Appearance: Dark / Light / Same as device; .ai/specs/light-mode.md).
 * Components read the palette with useColors(); their style sheets are made per palette with themed():
 *
 *   const useStyles = themed((colors) => ({ box: { backgroundColor: colors.bg } }));
 *   function Box() { const styles = useStyles(); … }
 *
 * Each palette's sheet is built once and reused, so switching is live and costs nothing per render.
 */

const AlwaysDark = createContext(false);

/** Everything inside stays dark in both modes: the video player and its panels sit over the picture. */
export function StayDark({ children }: { children: ReactNode }) {
  return createElement(AlwaysDark.Provider, { value: true }, children);
}

export function useColors(): Palette {
  const { appearance } = usePrefs();
  const scheme = useColorScheme();
  const dark = useContext(AlwaysDark);
  return dark ? darkColors : paletteFor(appearance, scheme);
}

type Styles = Parameters<typeof StyleSheet.create>[0];

/** Light mode is on (for the status bar and anything that must contrast with the page, not follow it). */
export function useIsLight(): boolean {
  return useColors() === lightColors;
}

export function themed<T extends Styles>(make: (colors: Palette) => T): () => T {
  const sheets = new Map<Palette, T>();
  return function useStyles(): T {
    const colors = useColors();
    let sheet = sheets.get(colors);
    if (!sheet) {
      sheet = StyleSheet.create(make(colors));
      sheets.set(colors, sheet);
    }
    return sheet;
  };
}
