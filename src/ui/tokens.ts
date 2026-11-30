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
  /** Error text and icons; the softer one for longer error lines. */
  danger: '#ff8787',
  dangerSoft: '#ffc9c9',
  /** "Someone else is watching" (amber, never the accent). */
  warning: '#f5b942',
  warningSoft: 'rgba(245,185,66,0.12)',
  warningBorder: 'rgba(245,185,66,0.45)',
  /** The TV side menu's tint, the phone tab bar and its top line. */
  rail: 'rgba(255,255,255,0.025)',
  bar: 'rgba(18,15,26,0.92)',
  barBorder: 'rgba(255,255,255,0.08)',
  /** Behind channel logos: many are white, so it stays dark in light mode too. */
  logoBox: 'rgba(255,255,255,0.06)',
  ...logo,
};

export type Palette = { [K in keyof typeof darkColors]: string };

/**
 * Light, "Studio grey" (.ai/specs/light-mode.md): the website's neutral grey, white cards, a deeper plum. Same
 * names as dark: "accentLight" is the accent for text and icons, so on a light background it is a darker plum.
 * Lives here until @mrvoje/design gets a light native set.
 */
export const lightColors: Palette = {
  bg: '#e8e8ec',
  bgRaised: '#f4f4f7',
  text: '#141218',
  textSoft: '#2f2b35',
  textMuted: '#524e59',
  textFaint: '#5a5661',
  onLight: '#120e18',
  glass: '#dcdce2',
  glassStrong: '#d2d2da',
  border: '#d4d4dc',
  focusRing: '#141218',
  live: '#c92a2a',
  accent: plum[700],
  accentLight: plum[700],
  accentLighter: plum[800],
  accentSoft: '#e0d3ee',
  accentRing: alpha(plum[700], 0.5),
  danger: '#b02222',
  dangerSoft: '#a61e1e',
  warning: '#8a5a00',
  warningSoft: 'rgba(245,185,66,0.18)',
  warningBorder: 'rgba(176,120,0,0.45)',
  rail: '#dedee4',
  bar: 'rgba(244,244,247,0.96)',
  barBorder: '#d4d4dc',
  logoBox: '#2b2236',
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
