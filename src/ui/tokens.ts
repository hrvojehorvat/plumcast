/**
 * Plumcast design tokens. Palette, surfaces, radii and fonts come from @mrvoje/design (shared
 * with the website's `.theme-purple`); only the logo colours and TV layout sizes live here.
 */
import { nativeColors, nativeFont, plum, radius } from '@mrvoje/design';

export { plum, radius };

/** `#rrggbb` → `rgba(r,g,b,alpha)`. */
function alpha(hex: string, a: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`;
}

const logo = {
  logoFrom: '#c58cf0',
  logoTo: '#6a2aa3',
  logoTile: '#1a1424',
  logoStem: '#b98ad8',
  logoLeaf: '#8fdc9c',
};

/** Dark (the default, and how Plumcast always looked). */
export const darkColors = {
  ...nativeColors,
  accent: plum[500],
  accentLight: plum[300],
  accentLighter: plum[200],
  accentSoft: alpha(plum[500], 0.2),
  accentRing: alpha(plum[500], 0.6),
  ...logo,
};

export type Palette = { [K in keyof typeof darkColors]: string };

/**
 * Light, "Lavender mist" (.ai/specs/light-mode.md). Same names as dark: "accentLight" is the accent for text and
 * icons, so on a light background it is a darker plum. Lives here until @mrvoje/design gets a light native set.
 */
export const lightColors: Palette = {
  bg: '#f6f2fb',
  bgRaised: '#ffffff',
  text: '#1c1424',
  textSoft: '#3d3349',
  textMuted: '#5f566d',
  textFaint: '#6b627a',
  onLight: '#120e18',
  glass: '#ebe3f5',
  glassStrong: '#e4d7f3',
  border: '#e4daf0',
  focusRing: '#4a2566',
  live: '#c92a2a',
  accent: plum[600],
  accentLight: plum[700],
  accentLighter: plum[800],
  accentSoft: '#e9dcf7',
  accentRing: alpha(plum[600], 0.5),
  ...logo,
};

/**
 * The dark palette as a fixed object, for code that isn't themed yet and for what stays dark in both modes
 * (the video player over its picture). Screens use useColors() / themed() from ./theme.
 */
export const colors: Palette = darkColors;

export type Appearance = 'dark' | 'light' | 'device';

/** Settings → Appearance to a palette; "Same as device" is dark when the device says nothing. */
export function paletteFor(appearance: Appearance, deviceScheme: string | null | undefined): Palette {
  const mode = appearance === 'device' ? (deviceScheme === 'light' ? 'light' : 'dark') : appearance;
  return mode === 'light' ? lightColors : darkColors;
}

export const font = nativeFont;

export type FontWeight = keyof typeof font;

/**
 * Sizes of the TV / wide layout. A 1080p TV is only 960 × 540 layout points, so everything is
 * sized to fit that: menu rail + categories + list + side pane side by side.
 */
export const tv = {
  /** Page padding next to the menu rail. */
  padX: 20,
  padTop: 18,
  padBottom: 12,
  /** Gap between columns. */
  gap: 14,
  /** Left column (categories); on a narrower screen it shrinks down to sideMin. */
  side: 190,
  sideMin: 130,
  /** Narrowest a list column (channels, …) may get, so it never collapses. */
  listMin: 200,
  /** Page title (Live TV, Movies, …). */
  title: 22,
  /** Column heading (category name). */
  heading: 15,
} as const;
