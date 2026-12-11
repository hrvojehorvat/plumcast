import type { BufferLevel } from '../core/buffer';
import type { LiveBuffer } from '../core/liveDelay';
import type { ViewStyle } from 'react-native';
import type { MediaTrack } from '../core/tracks';

export interface VideoProps {
  /** Stream URL (already a playable link). Changing it starts the new stream. */
  url: string;
  muted?: boolean;
  /** Web: the full-screen player's picture (not a preview); on iPhone it goes into iOS's own player (fullscreen.web.ts). */
  fullscreenTarget?: boolean;
  /** Live streams keep up with the live edge; replays play like a file. Default true. */
  live?: boolean;
  paused?: boolean;
  /** iPhone: iOS's own player closed paused (true) or playing after a pause in Plumcast (false); `paused` should follow. */
  onPausedChange?: (paused: boolean) => void;
  style?: ViewStyle;
  /** First frame is on screen. */
  onPlaying?: () => void;
  onBuffering?: (buffering: boolean) => void;
  /** The stream failed (network, codec, server refused). */
  onError?: (message: string) => void;
  /** Playback position in seconds, a few times a second. */
  onProgress?: (seconds: number) => void;
  /** A replay or movie reached its end. */
  onEnd?: () => void;
  /** Files (movies): start here, in seconds, once the file is open. */
  startAt?: number;
  /** Files: jump within the open file. A new object (even with the same seconds) seeks again. */
  seek?: { seconds: number } | null;
  /** Files: length in seconds once known. */
  onDuration?: (seconds: number) => void;
  /** Measured download speed (bit/s), now and then while the stream loads (Android). Not in the first seconds. */
  onBandwidth?: (bps: number) => void;
  /** The picture's size in pixels once known, and again when it changes (HLS quality switch). */
  onSize?: (width: number, height: number) => void;
  /** Android: the stream's audio and subtitle tracks, once open and again when they change. */
  onTracks?: (tracks: { audio: MediaTrack[]; text: MediaTrack[] }) => void;
  /** Android: play this audio track (a MediaTrack index); undefined = the stream's default. */
  audioTrack?: number;
  /** Android: show this subtitle track (a MediaTrack index); null or undefined = no subtitles. */
  textTrack?: number | null;
  /** Browser: a new stream on the same <video> (the component is kept; a new key would replace the element). */
  streamKey?: string;
  /** Web replays (.ts): the stream's length in seconds, so reading keeps just ahead of playback (src/player/pacedLoader.ts). */
  lengthSeconds?: number;
  /** Files: how far to load ahead (src/core/buffer.ts); fixed for the stream. Default Small. Web: replays (.ts) only. */
  buffer?: BufferLevel;
  /** Files: wait for HEAD_START_MS of video before playing (continuing on a slow connection). */
  headStart?: boolean;
  /** Files: the average bitrate Auto buffer went by (provider or size ÷ length), for the stats. */
  averageBps?: number | null;
  /** Live: play behind live with this reserve (src/core/liveDelay.ts); fixed for the stream. Null = at the live edge. */
  liveBuffer?: LiveBuffer | null;
  /** Live: drops since the channel opened (each reconnected), for the live stats. */
  liveDrops?: number;
  /** Live: the account's open / allowed streams just before the player opened (Xtream), for the live stats. */
  liveAccount?: { active: number; max: number } | null;
}
