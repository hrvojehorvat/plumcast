/**
 * Real browser fullscreen while a player is open, like YouTube. The whole page goes fullscreen (the player is drawn
 * above it). Browsers allow this only right after a click or key press, so it is called when the player opens.
 * Esc leaves fullscreen first (the browser keeps that key), the next Esc closes the player; `f` switches it.
 *
 * iPhone (Safari and Chrome, both WebKit; Safari 27 too) has no page fullscreen: only a <video> can, in iOS's own
 * player, and only from a tap. So the iPhone browser gets a Full screen button (page first should an iPhone ever list
 * it, else the video). Added to the Home Screen the app already fills the screen.
 */
type Doc = Document & { webkitFullscreenElement?: Element | null; webkitExitFullscreen?: () => Promise<void> | void };
type El = HTMLElement & { webkitRequestFullscreen?: () => Promise<void> | void };
type IosVideo = HTMLVideoElement & {
  webkitEnterFullscreen?: () => void;
  webkitExitFullscreen?: () => void;
  webkitDisplayingFullscreen?: boolean;
  webkitPresentationMode?: string;
  webkitSetPresentationMode?: (mode: string) => void;
};

const doc = () => (typeof document === 'undefined' ? null : (document as Doc));
const isPageFullscreen = () => !!(doc()?.fullscreenElement ?? doc()?.webkitFullscreenElement);

function quietly(run: () => Promise<void> | void) {
  try {
    Promise.resolve(run()).catch(() => {});
  } catch {
    // Not allowed now (no click before it) or not supported: the player still works in the window.
  }
}

const pageFullscreenSupported = () => {
  const el = doc()?.documentElement as El | undefined;
  return !!(el?.requestFullscreen || el?.webkitRequestFullscreen);
};

/** Opened from the Home Screen icon: no browser bars already. */
const isHomeScreenApp = () =>
  typeof window !== 'undefined' &&
  ((navigator as Navigator & { standalone?: boolean }).standalone === true || window.matchMedia?.('(display-mode: standalone)').matches);

/** An iPhone (or iPod): every browser there is Safari's engine. */
const isIphone = () => typeof navigator !== 'undefined' && /iPhone|iPod/.test(navigator.userAgent);

/** iPhone in the browser (not the Home Screen app): the players show a Full screen button. */
const iphoneBrowser = () =>
  typeof HTMLVideoElement !== 'undefined' &&
  !isHomeScreenApp() &&
  'webkitEnterFullscreen' in HTMLVideoElement.prototype &&
  (isIphone() || !pageFullscreenSupported());

function requestPage(): boolean {
  const el = doc()?.documentElement as El | undefined;
  if (el?.requestFullscreen) quietly(() => el.requestFullscreen({ navigationUI: 'hide' }));
  else if (el?.webkitRequestFullscreen) quietly(() => el.webkitRequestFullscreen!());
  else return false;
  return true;
}

// ---- iPhone: the player's <video> in iOS's player ----

const playerVideos = new Set<IosVideo>();

/** A full-screen player's <video> (not previews), while it is mounted. Nothing is requested here (no tap). */
export function registerPlayerVideo(el: HTMLVideoElement): () => void {
  playerVideos.add(el as IosVideo);
  return () => playerVideos.delete(el as IosVideo);
}

export const showFullscreenButton = iphoneBrowser;

/** Opening a player: page fullscreen where the browser has it. */
export function enterFullscreen() {
  if (!doc() || isPageFullscreen()) return;
  requestPage();
}

const area = (v: HTMLVideoElement) => {
  if (!v.isConnected) return 0;
  const r = v.getBoundingClientRect();
  return Math.max(0, r.width) * Math.max(0, r.height);
};
const biggest = (videos: HTMLVideoElement[]) =>
  (videos.filter((v) => area(v) > 0).sort((a, b) => area(b) - area(a))[0] as IosVideo | undefined) ?? null;

/**
 * The video to fill the screen with: the biggest player video on screen, else the biggest one playing. Asking one
 * remembered element did nothing on the user's iPhone (it was no longer the one on screen); this works (2026-12-11).
 */
function targetVideo(): IosVideo | null {
  if (typeof document === 'undefined') return null;
  return biggest([...playerVideos]) ?? biggest(Array.from(document.querySelectorAll('video')).filter((v) => !v.paused));
}

function enterVideo(v: IosVideo) {
  try {
    if (v.webkitEnterFullscreen) v.webkitEnterFullscreen();
    else v.webkitSetPresentationMode?.('fullscreen');
  } catch {
    // Not allowed now: the player stays in the page.
  }
}

const fullscreenVideo = () =>
  typeof document === 'undefined' ? null : ((Array.from(document.querySelectorAll('video')) as IosVideo[]).find((v) => v.webkitDisplayingFullscreen) ?? null);

/**
 * iPhone, the Full screen button (this tap allows it): the whole page where Safari lists page fullscreen, else the
 * <video> in iOS's player; a refused page request falls back to the video.
 */
function tapFullscreen() {
  const v = targetVideo();
  const d = doc();
  if (!v) return;
  const onPageError = () => enterVideo(v);
  if (!requestPage()) return enterVideo(v);
  d?.addEventListener('fullscreenerror', onPageError, { once: true });
  d?.addEventListener('webkitfullscreenerror', onPageError, { once: true });
  setTimeout(() => {
    d?.removeEventListener('fullscreenerror', onPageError);
    d?.removeEventListener('webkitfullscreenerror', onPageError);
  }, 1500);
}

export function exitFullscreen() {
  const v = fullscreenVideo();
  if (v?.webkitExitFullscreen) quietly(() => v.webkitExitFullscreen!());
  const d = doc();
  if (!d || !isPageFullscreen()) return;
  if (d.exitFullscreen) quietly(() => d.exitFullscreen());
  else if (d.webkitExitFullscreen) quietly(() => d.webkitExitFullscreen!());
}

export function toggleFullscreen() {
  if (isPageFullscreen() || fullscreenVideo()) exitFullscreen();
  else if (iphoneBrowser()) tapFullscreen();
  else enterFullscreen();
}
