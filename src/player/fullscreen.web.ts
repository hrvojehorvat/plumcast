/**
 * Real browser fullscreen while a player is open, like YouTube. The whole page goes fullscreen (the player is drawn
 * above it). Browsers allow this only right after a click or key press, so it is called when the player opens.
 * Esc leaves fullscreen first (the browser keeps that key), the next Esc closes the player; `f` switches it.
 *
 * iPhone (Safari and Chrome, both WebKit) has no page fullscreen: only a <video> can, in iOS's own player. There the
 * player's picture goes into iOS's player instead (tried at open, again once the video has loaded), and the player gets
 * a Full screen button for when that was refused or left. Added to the Home Screen the app already fills the screen.
 */
type Doc = Document & { webkitFullscreenElement?: Element | null; webkitExitFullscreen?: () => Promise<void> | void };
type El = HTMLElement & { webkitRequestFullscreen?: () => Promise<void> | void };
type IosVideo = HTMLVideoElement & { webkitEnterFullscreen?: () => void; webkitExitFullscreen?: () => void; webkitDisplayingFullscreen?: boolean };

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
/** A player just opened (or the button was pressed): put its video into iOS's player as soon as it can go. */
let wantVideo = false;

function tryVideo() {
  const v = playerVideo;
  if (!wantVideo || !v || v.webkitDisplayingFullscreen || !v.webkitEnterFullscreen) return;
  try {
    v.webkitEnterFullscreen();
  } catch {
    // Not loaded yet: tried again at 'loadedmetadata'.
  }
}

const onBegin = () => {
  wantVideo = false;
};

/** The full-screen player's <video> (not previews); null when it goes away. */
export function setPlayerVideo(el: HTMLVideoElement | null) {
  // A reconnect or the next stream replaces the <video>, which drops it out of iOS's player: the new one goes back in.
  if (!el && playerVideo?.webkitDisplayingFullscreen) wantVideo = true;
  playerVideo?.removeEventListener('webkitbeginfullscreen', onBegin);
  playerVideo?.removeEventListener('loadedmetadata', tryVideo);
  playerVideo = el as IosVideo | null;
  if (!playerVideo || !videoOnly()) return;
  playerVideo.addEventListener('webkitbeginfullscreen', onBegin);
  playerVideo.addEventListener('loadedmetadata', tryVideo);
  tryVideo();
}

/** iPhone in the browser: the players show a Full screen button. */
export const showFullscreenButton = videoOnly;

export function enterFullscreen() {
  if (videoOnly()) {
    wantVideo = true;
    tryVideo();
    return;
  }
  const d = doc();
  if (!d || isPageFullscreen()) return;
  const el = d.documentElement as El;
  if (el.requestFullscreen) quietly(() => el.requestFullscreen({ navigationUI: 'hide' }));
  else if (el.webkitRequestFullscreen) quietly(() => el.webkitRequestFullscreen!());
}

export function exitFullscreen() {
  wantVideo = false;
  if (playerVideo?.webkitDisplayingFullscreen && playerVideo.webkitExitFullscreen) quietly(() => playerVideo!.webkitExitFullscreen!());
  const d = doc();
  if (!d || !isPageFullscreen()) return;
  if (d.exitFullscreen) quietly(() => d.exitFullscreen());
  else if (d.webkitExitFullscreen) quietly(() => d.webkitExitFullscreen!());
}

const errorName = (e: unknown) => (e instanceof Error ? `${e.name}: ${e.message}` : String(e));

/**
 * iPhone, the Full screen button: into iOS's player now (this tap allows it), by both ways a phone may offer: the
 * older webkitEnterFullscreen and the standard requestFullscreen on the video. TEMPORARY (2026-12-11): when neither
 * works, a message shows what the phone answered, to find out why taps did nothing; remove once known.
 */
function tapVideo() {
  wantVideo = true;
  const v = playerVideo;
  const notes: string[] = [];
  if (!v) notes.push('no video element');
  else {
    notes.push(`loaded: ${v.readyState}, playing: ${!v.paused}, in iOS player: ${!!v.webkitDisplayingFullscreen}`);
    if (v.webkitEnterFullscreen) {
      try {
        v.webkitEnterFullscreen();
        notes.push('webkitEnterFullscreen: no error');
      } catch (e) {
        notes.push(`webkitEnterFullscreen: ${errorName(e)}`);
      }
    } else notes.push('webkitEnterFullscreen: missing');
    const standard = v.requestFullscreen ?? (v as unknown as El).webkitRequestFullscreen;
    if (standard) {
      try {
        Promise.resolve(standard.call(v)).then(
          () => notes.push('requestFullscreen: ok'),
          (e: unknown) => notes.push(`requestFullscreen: ${errorName(e)}`),
        );
      } catch (e) {
        notes.push(`requestFullscreen: ${errorName(e)}`);
      }
    } else notes.push('requestFullscreen: missing');
  }
  setTimeout(() => {
    if (playerVideo?.webkitDisplayingFullscreen || isPageFullscreen()) return;
    if (typeof window !== 'undefined') window.alert(`Full screen didn't open. Please send this text to the developer:\n${notes.join('\n')}\n${navigator.userAgent}`);
  }, 1200);
}

export function toggleFullscreen() {
  if (isPageFullscreen() || playerVideo?.webkitDisplayingFullscreen) exitFullscreen();
  else if (videoOnly()) tapVideo();
  else enterFullscreen();
}
