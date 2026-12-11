/**
 * Real browser fullscreen while a player is open, like YouTube. The whole page goes fullscreen (the player is drawn
 * above it). Browsers allow this only right after a click or key press, so it is called when the player opens.
 * Esc leaves fullscreen first (the browser keeps that key), the next Esc closes the player; `f` switches it.
 *
 * iPhone (Safari and Chrome, both WebKit) has no page fullscreen: only a <video> can, in iOS's own player, and only
 * from a tap while it plays. So there it happens only from the player's Full screen button, never by itself: a
 * request without a tap is refused but can leave the video "waiting to enter fullscreen", and iOS then silently
 * ignored every later request, the button's too (report from the user's iPhone, 2026-12-11). Added to the Home Screen
 * the app already fills the screen.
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

/**
 * iPhone in the browser: only the video itself can fill the screen. Decided by the device too: an iPhone may list
 * the page fullscreen functions without doing anything with them, which left the page with its bars and no button.
 */
const videoOnly = () =>
  typeof HTMLVideoElement !== 'undefined' &&
  !isHomeScreenApp() &&
  'webkitEnterFullscreen' in HTMLVideoElement.prototype &&
  (isIphone() || !pageFullscreenSupported());

// ---- iPhone: the player's <video> in iOS's player ----

let playerVideo: IosVideo | null = null;

/** The full-screen player's <video> (not previews); null when it goes away. Nothing is requested here (no tap). */
export function setPlayerVideo(el: HTMLVideoElement | null) {
  playerVideo = el as IosVideo | null;
}

/** iPhone in the browser: the players show a Full screen button. */
export const showFullscreenButton = videoOnly;

/** Opening a player: page fullscreen where the browser has it. iPhone: nothing (only the button's tap can). */
export function enterFullscreen() {
  if (videoOnly()) return;
  const d = doc();
  if (!d || isPageFullscreen()) return;
  const el = d.documentElement as El;
  if (el.requestFullscreen) quietly(() => el.requestFullscreen({ navigationUI: 'hide' }));
  else if (el.webkitRequestFullscreen) quietly(() => el.webkitRequestFullscreen!());
}

const errorName = (e: unknown) => (e instanceof Error ? `${e.name}: ${e.message}` : String(e));

/**
 * iPhone, the Full screen button: into iOS's player now (this tap allows it). A request left hanging (a refused one,
 * from an older version that tried without a tap) is cleared first. TEMPORARY (2026-12-11): when it still doesn't
 * open, a message shows what the phone answered; remove once iPhone full screen is confirmed working.
 */
function tapVideo() {
  const v = playerVideo;
  const notes: string[] = [];
  if (!v) notes.push('no video element');
  else {
    notes.push(`loaded: ${v.readyState}, playing: ${!v.paused}, mode before: ${v.webkitPresentationMode ?? '?'}`);
    if (v.webkitPresentationMode && v.webkitPresentationMode !== 'inline') {
      try {
        v.webkitExitFullscreen?.();
        notes.push('cleared a hanging request');
      } catch (e) {
        notes.push(`clear: ${errorName(e)}`);
      }
    }
    try {
      if (v.webkitEnterFullscreen) v.webkitEnterFullscreen();
      else if (v.webkitSetPresentationMode) v.webkitSetPresentationMode('fullscreen');
      notes.push(`enter: no error, mode after: ${v.webkitPresentationMode ?? '?'}`);
    } catch (e) {
      notes.push(`enter: ${errorName(e)}`);
    }
  }
  setTimeout(() => {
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
  else if (videoOnly()) tapVideo();
  else enterFullscreen();
}
