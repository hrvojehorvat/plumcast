import { Platform, useWindowDimensions } from 'react-native';

/** Web only (dev testing): `?tv` in the address shows the TV layout at any window size. */
const forceTv = Platform.OS === 'web' && typeof location !== 'undefined' && new URLSearchParams(location.search).has('tv');

/** Real TV, or the browser forced into the TV layout: the remote drives scrolling, not fingers or the wheel. */
export const remoteOnly = Platform.isTV || forceTv;

/** TV and large windows get the sidebar; phones get bottom tabs. */
export function useWideLayout(): boolean {
  const { width } = useWindowDimensions();
  return Platform.isTV || forceTv || width >= 900;
}
