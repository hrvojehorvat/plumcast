/**
 * Real browser fullscreen while a player is open, like YouTube. The whole page goes fullscreen (the player is drawn
 * above it). Browsers allow this only right after a click or key press, so it is called when the player opens.
 * Esc leaves fullscreen first (the browser keeps that key), the next Esc closes the player; `f` switches it.
 *
 * iPhone (Safari and Chrome, both WebKit): older ones have no page fullscreen, only a <video> in iOS's own player;
 * Safari 27 lists page fullscreen. Both need a tap, so the iPhone browser also gets a Full screen button (page first,
 * then the video). Added to the Home Screen the app already fills the screen.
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

let playerVideo: IosVideo | null = null;

/** The full-screen player's <video> (not previews); null when it goes away. Nothing is requested here (no tap). */
export function setPlayerVideo(el: HTMLVideoElement | null) {
  playerVideo = el as IosVideo | null;
}

export const showFullscreenButton = iphoneBrowser;

/** Opening a player: page fullscreen where the browser has it (an iPhone with Safari 27 lists it too). */
export function enterFullscreen() {
  if (!doc() || isPageFullscreen()) return;
  requestPage();
}

const errorName = (e: unknown) => (e instanceof Error ? `${e.name}: ${e.message}` : String(e));

function enterVideo(v: IosVideo, notes: string[]) {
  try {
    if (v.webkitEnterFullscreen) v.webkitEnterFullscreen();
    else v.webkitSetPresentationMode?.('fullscreen');
    notes.push(`video: no error, mode after: ${v.webkitPresentationMode ?? '?'}`);
  } catch (e) {
    notes.push(`video: ${errorName(e)}`);
  }
}

/**
 * iPhone, the Full screen button (this tap allows it): the whole page where Safari lists page fullscreen (what
 * worked on 2026-12-10), else the <video> in iOS's player; a refused page request falls back to the video. Asking
 * the video first did nothing on Safari 27 (no error, stayed inline; report 2026-12-11). TEMPORARY (2026-12-11):
 * when nothing opens, a message shows what the phone answered; remove once iPhone full screen is confirmed working.
 */
function tapFullscreen() {
  const v = playerVideo;
  const d = doc();
  const notes: string[] = [`loaded: ${v?.readyState ?? 'no video'}, playing: ${v ? !v.paused : '?'}, mode before: ${v?.webkitPresentationMode ?? '?'}`];
  const onPageError = () => {
    notes.push('page: refused');
    if (v) enterVideo(v, notes);
  };
  d?.addEventListener('fullscreenerror', onPageError, { once: true });
  d?.addEventListener('webkitfullscreenerror', onPageError, { once: true });
  if (requestPage()) notes.push(`page: asked (${d?.documentElement.requestFullscreen ? 'standard' : 'webkit'})`);
  else {
    notes.push('page: not listed');
    if (v) enterVideo(v, notes);
  }
  setTimeout(() => {
    d?.removeEventListener('fullscreenerror', onPageError);
    d?.removeEventListener('webkitfullscreenerror', onPageError);
    if (playerVideo?.webkitDisplayingFullscreen || isPageFullscreen()) return;
    notes.push(`mode 1 s later: ${playerVideo?.webkitPresentationMode ?? '?'}`);
    if (typeof window !== 'undefined') window.alert(`Full screen didn't open. Please send this text to the developer:\n${notes.join('\n')}\n${navigator.userAgent}`);
  }, 1200);
}

export function exitFullscreen() {
  if (playerVideo?.webkitDisplayingFullscreen && playerVideo.webkitExitFullscreen) quietly(() => playerVideo!.webkitExitFullscreen!());
  const d = doc();
  if (!d || !isPageFullscreen()) return;
  if (d.exitFullscreen) quietly(() => d.exitFullscreen());
  else if (d.webkitExitFullscreen) quietly(() => d.webkitExitFullscreen!());
}

export function toggleFullscreen() {
  if (isPageFullscreen() || playerVideo?.webkitDisplayingFullscreen) exitFullscreen();
  else if (iphoneBrowser()) tapFullscreen();
  else enterFullscreen();
}
