import mpegts from 'mpegts.js';
import { aheadSeconds, secondsAhead, shouldWait } from '../core/replayPacing';
import { createTsRepair, type Hole } from '../core/tsRepair';

/**
 * mpegts.js loader for replays (`.ts` timeshift links). The provider sends a replay far faster than real time and
 * ignores byte ranges (it answers 206, but from the first byte). mpegts.js's own loader reads as fast as the server
 * sends, the browser's buffer fills, mpegts.js stops and later resumes with a range request, and the programme
 * starts over without sound. This one reads only while the video holds less than the Movie buffer's seconds ahead (the server
 * waits meanwhile, like Media3 on Android; src/core/replayPacing.ts), and refuses to resume mid-way: that error makes the player open a new
 * link at the position reached instead. (The provider's HLS replays can't help: their pieces are cut mid-packet,
 * which breaks a frame at every piece in the browser's decoder; probe 2026-12-11.) The bytes pass through
 * src/core/tsRepair.ts first: recordings spliced with garbage or cut mid-picture otherwise stop mpegts.js or Chrome's
 * decoder for good at the first joint (the replay then reopened the same minute again and again).
 */

interface Range {
  from: number;
  to: number;
}
interface LoaderBase {
  _status: number;
  _needStash: boolean;
  _onContentLengthKnown: ((length: number) => void) | null;
  _onDataArrival: ((chunk: ArrayBuffer, byteStart: number, received: number) => void) | null;
  _onError: ((type: string, info: { code: number; msg: string }) => void) | null;
  _onComplete: ((from: number, to: number) => void) | null;
  isWorking(): boolean;
  destroy(): void;
}
type LoaderClass = new (typeName: string) => LoaderBase;

const Status = mpegts.LoaderStatus as unknown as Record<'kIdle' | 'kConnecting' | 'kBuffering' | 'kError' | 'kComplete', number>;
const Errors = mpegts.LoaderErrors as unknown as Record<'EXCEPTION' | 'HTTP_STATUS_CODE_INVALID' | 'EARLY_EOF', string>;
const WAIT_MS = 500;

/**
 * `levelAheadS`: how far the Movie buffer level reads ahead (capped by aheadSeconds). `lengthS`: the stream's length
 * in seconds, when known (paces by bytes too). `onHole`: a hole in the recording was closed (the player adds its
 * seconds back to the position).
 */
export function pacedLoader(media: HTMLVideoElement, levelAheadS: number, lengthS: number | null, onHole?: (hole: Hole) => void): LoaderClass {
  const Base = mpegts.BaseLoader as unknown as LoaderClass;
  return class PacedLoader extends Base {
    static isSupported() {
      return typeof fetch === 'function' && typeof ReadableStream === 'function';
    }

    private abortController: AbortController | null = null;
    /** Bytes read from the server (pacing, length check) and bytes handed to mpegts.js (after the repair). */
    private received = 0;
    private delivered = 0;
    private contentLength: number | null = null;

    constructor() {
      super('paced-loader');
      this._needStash = true;
    }

    destroy() {
      if (this.isWorking()) this.abort();
      super.destroy();
    }

    open(dataSource: { url: string }, range: Range) {
      this.received = 0;
      this.delivered = 0;
      if (range.from > 0) {
        // The server would send the programme from its start again.
        this._status = Status.kError;
        this._onError?.(Errors.EXCEPTION, { code: -1, msg: 'replay stream cannot resume mid-way' });
        return;
      }
      const controller = new AbortController();
      this.abortController = controller;
      this._status = Status.kConnecting;
      void this.load(dataSource.url, controller.signal);
    }

    abort() {
      this.abortController?.abort();
      this._status = Status.kComplete;
    }

    private async load(url: string, signal: AbortSignal) {
      try {
        const res = await fetch(url, { signal, mode: 'cors', cache: 'default' });
        if (!res.ok || !res.body) {
          this._status = Status.kError;
          this._onError?.(Errors.HTTP_STATUS_CODE_INVALID, { code: res.status, msg: res.statusText });
          return;
        }
        // The size: Content-Length, or the total in Content-Range (this provider sends both; some proxies drop the first).
        const total = /\/(\d+)\s*$/.exec(res.headers.get('Content-Range') ?? '')?.[1];
        const length = Number(res.headers.get('Content-Length')) || Number(total);
        if (length > 0) {
          this.contentLength = length;
          this._onContentLengthKnown?.(length);
        }
        const reader = res.body.getReader();
        const repair = createTsRepair((hole) => {
          console.warn(`[player] replay skips a ${Math.round(hole.seconds)} s hole in the recording`);
          onHole?.(hole);
        });
        const deliver = (bytes: Uint8Array) => {
          if (!bytes.length) return;
          const byteStart = this.delivered;
          this.delivered += bytes.byteLength;
          // mpegts.js wants an ArrayBuffer of exactly this chunk.
          const chunk = bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength ? bytes.buffer : bytes.slice().buffer;
          this._onDataArrival?.(chunk as ArrayBuffer, byteStart, this.delivered);
        };
        for (;;) {
          const bytesPerSecond = this.contentLength && lengthS && lengthS > 0 ? this.contentLength / lengthS : null;
          const aheadS = aheadSeconds(levelAheadS, bytesPerSecond);
          while (!signal.aborted && shouldWait(secondsAhead(media), this.received, bytesPerSecond, media.currentTime, aheadS)) {
            await new Promise((r) => setTimeout(r, WAIT_MS));
          }
          if (signal.aborted) {
            void reader.cancel().catch(() => undefined);
            return;
          }
          const { done, value } = await reader.read();
          if (signal.aborted) return;
          if (done) break;
          this._status = Status.kBuffering;
          this.received += value.byteLength;
          deliver(repair.push(value));
        }
        deliver(repair.flush());
        if (repair.repairs) console.warn(`[player] replay repaired at ${repair.repairs} joint(s) in the recording`);
        if (this.contentLength !== null && this.received < this.contentLength) {
          this._status = Status.kError;
          this._onError?.(Errors.EARLY_EOF, { code: -1, msg: 'replay stream ended early' });
          return;
        }
        this._status = Status.kComplete;
        this._onComplete?.(0, this.delivered - 1);
      } catch (error) {
        if (signal.aborted) return;
        this._status = Status.kError;
        this._onError?.(Errors.EXCEPTION, { code: -1, msg: error instanceof Error ? error.message : String(error) });
      }
    }
  };
}
