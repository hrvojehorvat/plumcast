/**
 * Real browser fullscreen while a player is open, like YouTube. The whole page goes fullscreen (the player is drawn
 * above it). Browsers allow this only right after a click or key press, so it is called when the player opens.
 * Esc leaves fullscreen first (the browser keeps that key), the next Esc closes the player; `f` switches it.
 * iPhone Safari has no page fullscreen: nothing happens there.
 */
type Doc = Document & { webkitFullscreenElement?: Element | null; webkitExitFullscreen?: () => Promise<void> | void };
type El = HTMLElement & { webkitRequestFullscreen?: () => Promise<void> | void };

const doc = () => (typeof document === 'undefined' ? null : (document as Doc));
const isFullscreen = () => !!(doc()?.fullscreenElement ?? doc()?.webkitFullscreenElement);

function quietly(run: () => Promise<void> | void) {
  try {
    Promise.resolve(run()).catch(() => {});
  } catch {
    // Not allowed now (no click before it) or not supported: the player still works in the window.
  }
}

export function enterFullscreen() {
  const d = doc();
  if (!d || isFullscreen()) return;
  const el = d.documentElement as El;
  if (el.requestFullscreen) quietly(() => el.requestFullscreen({ navigationUI: 'hide' }));
  else if (el.webkitRequestFullscreen) quietly(() => el.webkitRequestFullscreen!());
}

export function exitFullscreen() {
  const d = doc();
  if (!d || !isFullscreen()) return;
  if (d.exitFullscreen) quietly(() => d.exitFullscreen());
  else if (d.webkitExitFullscreen) quietly(() => d.webkitExitFullscreen!());
}

export function toggleFullscreen() {
  if (isFullscreen()) exitFullscreen();
  else enterFullscreen();
}
