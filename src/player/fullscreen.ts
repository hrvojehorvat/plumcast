/** Browser fullscreen for the player (fullscreen.web.ts). On Android the app is always full screen: nothing to do. */
export function enterFullscreen() {}
export function exitFullscreen() {}
export function toggleFullscreen() {}
export function registerPlayerVideo(_el: unknown): () => void {
  return () => {};
}
export const showFullscreenButton = () => false;
