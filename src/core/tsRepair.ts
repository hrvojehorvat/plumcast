/**
 * Repairs an MPEG-TS replay before the browser's decoder sees it. Some providers' recordings are spliced from pieces
 * with garbage bytes at each joint (NOVA TV replays, probe 2026-12-11: a run of 0xFF where packets should start).
 * mpegts.js can't find its footing after that and drops the rest of the stream, and even with the garbage removed the
 * frame cut at the joint makes Chrome's decoder fail. So at a joint this drops the garbage and the cut frame, finds
 * the next packet boundary, and resumes the video at the next keyframe (audio carries on).
 *
 * The recording's own gap (that part was never recorded) is closed: every timestamp after a hole is moved back by
 * the hole's length, so the browser plays straight on instead of holding the last picture for as long as the hole
 * lasts. Each closed hole is reported (`onHole`) so the player can add the skipped time back to its position
 * (`programmeSeconds`). PCRs are left as they are: mpegts.js times by PTS/DTS only.
 */

/** A closed hole: `at` seconds into the repaired stream (from its first timestamp), `seconds` of programme skipped. */
export interface Hole {
  at: number;
  seconds: number;
}

/** Where the programme is at `mediaSeconds` of the repaired stream: the stream's time plus the holes before it. */
export function programmeSeconds(mediaSeconds: number, holes: readonly Hole[]): number {
  let out = mediaSeconds;
  for (const h of holes) if (h.at <= mediaSeconds) out += h.seconds;
  return out;
}

const PACKET = 188;
const SYNC = 0x47;
/** Packets that must line up (0x47 every 188 bytes) to trust a new boundary after garbage. */
const CONFIRM = 3;
/** A video timestamp moving more than this (90 kHz ticks, 2 s) between frames is a joint without garbage. */
const JUMP_TICKS = 2 * 90_000;
const WRAP = 2 ** 33;
/** After a closed hole the next part starts this long (90 kHz, 0.1 s) after the last timestamp before it: room for
 * the last frame and for decode-order timestamps a little below the presentation ones. */
const HOLE_GAP_TICKS = 9_000;
const signed = (ticks: number) => ((((ticks % WRAP) + WRAP * 1.5) % WRAP) - WRAP / 2);
const mod = (ticks: number) => ((ticks % WRAP) + WRAP) % WRAP;
/** H.264 / H.265 / MPEG-2 video stream types in the PMT. */
const VIDEO_TYPES = new Set([0x1b, 0x24, 0x02]);

export interface TsRepair {
  /** Takes the next bytes of the stream, gives back the repaired bytes ready so far (whole packets). */
  push(chunk: Uint8Array): Uint8Array;
  /** The stream ended: everything still held back. */
  flush(): Uint8Array;
  /** Joints repaired so far. */
  readonly repairs: number;
}

const pidOf = (p: Uint8Array) => ((p[1] & 0x1f) << 8) | p[2];
const startsUnit = (p: Uint8Array) => (p[1] & 0x40) !== 0;
const payloadAt = (p: Uint8Array): number => {
  const control = (p[3] >> 4) & 3;
  if (!(control & 1)) return PACKET;
  return control & 2 ? 5 + p[4] : 4;
};

/** The presentation time (90 kHz) of a packet starting a frame, or null. */
function ptsOf(p: Uint8Array): number | null {
  const at = payloadAt(p);
  if (at + 14 > PACKET || p[at] !== 0 || p[at + 1] !== 0 || p[at + 2] !== 1 || !(p[at + 7] & 0x80)) return null;
  const b = p.subarray(at + 9, at + 14);
  return readTime(b);
}

const readTime = (b: Uint8Array) => ((b[0] >> 1) & 7) * 2 ** 30 + ((b[1] << 22) | ((b[2] >> 1) << 15) | (b[3] << 7) | (b[4] >> 1));
/** Writes a 33-bit PES time in place, keeping its 4-bit prefix and the marker bits. */
function writeTime(b: Uint8Array, t: number) {
  b[0] = (b[0] & 0xf0) | ((Math.floor(t / 2 ** 30) & 7) << 1) | 1;
  b[1] = (t >> 22) & 0xff;
  b[2] = (((t >> 15) & 0x7f) << 1) | 1;
  b[3] = (t >> 7) & 0xff;
  b[4] = ((t & 0x7f) << 1) | 1;
}

/** A video packet starting a keyframe: random access flag, or an IDR (H.264) / IRAP (H.265) picture in it. */
function isKeyframe(p: Uint8Array, h265: boolean): boolean {
  if (((p[3] >> 4) & 2) && p[4] > 0 && p[5] & 0x40) return true;
  const at = payloadAt(p);
  if (at + 9 > PACKET || p[at] !== 0 || p[at + 1] !== 0 || p[at + 2] !== 1) return false;
  for (let i = at + 9 + p[at + 8]; i + 3 < PACKET; i++) {
    if (p[i] !== 0 || p[i + 1] !== 0 || p[i + 2] !== 1) continue;
    const type = h265 ? (p[i + 3] >> 1) & 0x3f : p[i + 3] & 0x1f;
    if (h265 ? type >= 16 && type <= 21 : type === 5) return true;
  }
  return false;
}

export function createTsRepair(onHole?: (hole: Hole) => void): TsRepair {
  let carry = new Uint8Array(0);
  let pmtPid = -1;
  let videoPid = -1;
  let h265 = false;
  /** Packets since the current video frame started: held until the frame is known to be whole. */
  let held: Uint8Array[] = [];
  let heldHasVideo = false;
  let waitKey = false;
  let repairs = 0;
  /** Inside a run of garbage (it can span several chunks): counted as one joint. */
  let inGarbage = false;
  let lastPts: number | null = null;
  /** Timestamps unwrapped against the first one; parts of the recording by where they start, each with its shift
   * back (the holes before it). Packets go by their own time, so audio and video crossing a hole in either order
   * each get the right shift. */
  let firstTime: number | null = null;
  let maxTime = 0;
  const parts: { from: number; shift: number }[] = [{ from: -Infinity, shift: 0 }];

  /** Moves a frame-starting packet's PTS (and DTS) back by the holes before it; closes a new hole first. */
  const retime = (p: Uint8Array) => {
    if (!startsUnit(p)) return;
    const raw = ptsOf(p);
    if (raw === null) return;
    if (firstTime === null) firstTime = maxTime = raw;
    const time = firstTime + signed(raw - firstTime);
    if (time - maxTime > JUMP_TICKS) {
      const before = parts[parts.length - 1].shift;
      const skipped = time - maxTime - HOLE_GAP_TICKS;
      parts.push({ from: (time + maxTime) / 2, shift: before + skipped });
      onHole?.({ at: (maxTime - before - firstTime) / 90_000, seconds: skipped / 90_000 });
    }
    maxTime = Math.max(maxTime, time);
    let shift = 0;
    for (let i = parts.length - 1; i >= 0; i--) {
      if (parts[i].from <= time) {
        shift = parts[i].shift;
        break;
      }
    }
    if (!shift) return;
    const at = payloadAt(p);
    writeTime(p.subarray(at + 9, at + 14), mod(raw - shift));
    if ((p[at + 7] & 0xc0) === 0xc0 && at + 19 <= PACKET) {
      const dts = p.subarray(at + 14, at + 19);
      writeTime(dts, mod(readTime(dts) - shift));
    }
  };

  const readTables = (p: Uint8Array) => {
    const pid = pidOf(p);
    if (!startsUnit(p) || (pid !== 0 && pid !== pmtPid)) return;
    let at = payloadAt(p);
    if (at >= PACKET) return;
    at += 1 + p[at]; // pointer field
    if (pid === 0) {
      if (at + 12 <= PACKET) pmtPid = ((p[at + 10] & 0x1f) << 8) | p[at + 11];
      return;
    }
    const sectionEnd = Math.min(PACKET, at + 3 + (((p[at + 1] & 0x0f) << 8) | p[at + 2]) - 4);
    let i = at + 12 + (((p[at + 10] & 0x0f) << 8) | p[at + 11]);
    while (i + 5 <= sectionEnd) {
      const type = p[i];
      if (VIDEO_TYPES.has(type)) {
        videoPid = ((p[i + 1] & 0x1f) << 8) | p[i + 2];
        h265 = type === 0x24;
        return;
      }
      i += 5 + (((p[i + 3] & 0x0f) << 8) | p[i + 4]);
    }
  };

  const take = (p: Uint8Array, out: Uint8Array[]) => {
    readTables(p);
    const rawPts = startsUnit(p) ? ptsOf(p) : null;
    retime(p);
    if (videoPid < 0 || pidOf(p) !== videoPid) {
      (held.length ? held : out).push(p);
      return;
    }
    if (startsUnit(p)) {
      // The recording jumps here without garbage: the frame before is cut and the next ones may refer to pictures
      // that aren't there, which Chrome's decoder fails on. Same repair as for garbage.
      const pts = rawPts;
      if (pts !== null) {
        if (lastPts !== null && !waitKey && Math.abs(signed(pts - lastPts)) > JUMP_TICKS) cut();
        lastPts = pts;
      }
      if (waitKey && !isKeyframe(p, h265)) return;
      waitKey = false;
      out.push(...held);
      held = [p];
      heldHasVideo = true;
      return;
    }
    if (waitKey) return;
    held.push(p);
  };

  /** A joint: the frame in progress is cut, so its video packets go (audio and tables held with it stay), and the
   * video waits for the next keyframe. */
  function cut() {
    if (heldHasVideo) held = held.filter((p) => pidOf(p) !== videoPid);
    heldHasVideo = false;
    waitKey = videoPid >= 0;
    repairs++;
  }
  /** Garbage (one run can span several chunks: one joint). */
  const joint = () => {
    if (inGarbage) return;
    inGarbage = true;
    cut();
  };

  const drain = (final: boolean): Uint8Array => {
    const out: Uint8Array[] = [];
    let i = 0;
    const data = carry;
    while (i + PACKET <= data.length) {
      if (data[i] === SYNC) {
        inGarbage = false;
        take(data.subarray(i, i + PACKET), out);
        i += PACKET;
        continue;
      }
      // Find where packets line up again; without enough bytes to be sure, wait for more.
      let j = i + 1;
      let found = -1;
      for (; j + (CONFIRM - 1) * PACKET < data.length; j++) {
        let ok = true;
        for (let k = 0; k < CONFIRM && ok; k++) ok = data[j + k * PACKET] === SYNC;
        if (ok) {
          found = j;
          break;
        }
      }
      if (found < 0 && !final) {
        if (j > i + 1) {
          joint();
          i = j; // garbage so far can go; the rest waits for more bytes
        }
        break;
      }
      if (found < 0) {
        i = data.length;
        break;
      }
      joint();
      i = found;
    }
    carry = data.slice(i);
    if (final) {
      out.push(...held);
      held = [];
      carry = new Uint8Array(0);
    }
    return join(out);
  };

  return {
    push(chunk) {
      const next = new Uint8Array(carry.length + chunk.length);
      next.set(carry);
      next.set(chunk, carry.length);
      carry = next;
      return drain(false);
    },
    flush: () => drain(true),
    get repairs() {
      return repairs;
    },
  };
}

function join(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.length * PACKET);
  parts.forEach((p, i) => out.set(p, i * PACKET));
  return out;
}
