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

const area = (v: HTMLVideoElement) => {
  const r = v.getBoundingClientRect();
  return v.isConnected ? Math.max(0, r.width) * Math.max(0, r.height) : 0;
};

/** The video to fill the screen with: the player's, unless it's gone or has no size; then the biggest one playing. */
function targetVideo(): IosVideo | null {
  if (playerVideo && area(playerVideo) > 0) return playerVideo;
  const playing = Array.from(document.querySelectorAll('video')).filter((v) => !v.paused && area(v) > 0);
  return (playing.sort((a, b) => area(b) - area(a))[0] as IosVideo | undefined) ?? playerVideo;
}

const describe = (v: HTMLVideoElement, i: number) => {
  const r = v.getBoundingClientRect();
  const cs = getComputedStyle(v);
  const src = v.currentSrc || v.src || '';
  return `#${i}${v === playerVideo ? ' (player)' : ''}: ${Math.round(r.width)}x${Math.round(r.height)} at ${Math.round(r.left)},${Math.round(r.top)}, ${v.isConnected ? 'in page' : 'DETACHED'}, ${cs.display}/${cs.visibility}/opacity ${cs.opacity}, ${v.paused ? 'paused' : 'playing'}, ready ${v.readyState}, src ${src.split(':')[0] || 'none'}, size ${v.videoWidth}x${v.videoHeight}`;
};

/**
 * iPhone, the Full screen button (this tap allows it): the whole page where Safari lists page fullscreen, else the
 * <video> in iOS's player; a refused page request falls back to the video. TEMPORARY (2026-12-11): when nothing
 * opens, a message shows what the phone answered (every video on the page and every full-screen event in that
 * second); remove once iPhone full screen is confirmed working. A test page with plain videos works on the same phone.
 */
function tapFullscreen() {
  const v = targetVideo();
  const d = doc();
  const videos = Array.from(document.querySelectorAll('video'));
  const notes: string[] = videos.map(describe);
  if (playerVideo && !videos.includes(playerVideo)) notes.push(describe(playerVideo, -1));
  notes.push(`target: ${v ? (v === playerVideo ? 'player' : `#${videos.indexOf(v)}`) : 'none'}, mode before: ${v?.webkitPresentationMode ?? '?'}`);
  const events = ['webkitbeginfullscreen', 'webkitendfullscreen', 'webkitpresentationmodechanged', 'pause', 'emptied'];
  const t0 = Date.now();
  const onEvent = (e: Event) => notes.push(`event ${e.type} at ${Date.now() - t0} ms`);
  for (const name of events) v?.addEventListener(name, onEvent);
  const onPageError = () => {
    notes.push('page: refused');
    if (v) enterVideo(v, notes);
  };
  d?.addEventListener('fullscreenerror', onPageError, { once: true });
  d?.addEventListener('webkitfullscreenerror', onPageError, { once: true });
  if (requestPage()) notes.push(`page: asked (${d?.documentElement.requestFullscreen ? 'standard' : 'webkit'})`);
  else if (v) enterVideo(v, notes);
  setTimeout(() => {
    d?.removeEventListener('fullscreenerror', onPageError);
    d?.removeEventListener('webkitfullscreenerror', onPageError);
    for (const name of events) v?.removeEventListener(name, onEvent);
    if (v?.webkitDisplayingFullscreen || isPageFullscreen()) return;
    notes.push(`mode 1 s later: ${v?.webkitPresentationMode ?? '?'}, page hidden: ${document.hidden}`);
    if (typeof window !== 'undefined') window.alert(`Full screen didn't open. Please send this text to the developer:\n${notes.join('\n')}`);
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
  if (isPageFullscreen() || targetVideo()?.webkitDisplayingFullscreen) exitFullscreen();
  else if (iphoneBrowser()) tapFullscreen();
  else enterFullscreen();
}
