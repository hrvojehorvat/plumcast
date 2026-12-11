import { describe, expect, it } from 'vitest';
import { createTsRepair, programmeSeconds, type Hole } from './tsRepair';

const VIDEO = 256;
const AUDIO = 257;
const PMT = 4096;

/** A 188-byte packet: header, optional adaptation field with the random access flag, payload, 0xFF stuffing. */
function packet(pid: number, start: boolean, payload: number[], key = false): Uint8Array {
  const p = new Uint8Array(188).fill(0xff);
  p[0] = 0x47;
  p[1] = (start ? 0x40 : 0) | (pid >> 8);
  p[2] = pid & 0xff;
  let at = 4;
  if (key) {
    p[3] = 0x30;
    p[4] = 1;
    p[5] = 0x40;
    at = 6;
  } else p[3] = 0x10;
  p.set(payload, at);
  return p;
}

const pat = () => packet(0, true, [0, 0x00, 0xb0, 13, 0, 1, 0xc1, 0, 0, 0, 1, 0xe0 | (PMT >> 8), PMT & 0xff, 0, 0, 0, 0]);
const pmt = () =>
  packet(PMT, true, [0, 0x02, 0xb0, 23, 0, 1, 0xc1, 0, 0, 0xe0 | (VIDEO >> 8), VIDEO & 0xff, 0xf0, 0, 0x1b, 0xe0 | (VIDEO >> 8), VIDEO & 0xff, 0xf0, 0, 0x0f, 0xe0 | (AUDIO >> 8), AUDIO & 0xff, 0xf0, 0, 0, 0, 0, 0]);

/** PES header with a PTS (seconds). */
function pes(seconds: number): number[] {
  const t = Math.round(seconds * 90_000);
  const hi = Math.floor(t / 2 ** 30) & 7;
  return [0, 0, 1, 0xe0, 0, 0, 0x80, 0x80, 5, 0x21 | (hi << 1), (t >> 22) & 0xff, (((t >> 15) & 0x7f) << 1) | 1, (t >> 7) & 0xff, ((t & 0x7f) << 1) | 1];
}

/** One video frame: a starting packet (keyframe or not) and a continuation packet, tagged by `tag` in the payload. */
const frame = (seconds: number, tag: number, key = false) => [packet(VIDEO, true, [...pes(seconds), tag], key), packet(VIDEO, false, [tag])];
const audio = (tag: number) => packet(AUDIO, true, [tag]);

const concat = (parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
};

/** Runs bytes through the repair in chunks of `size`. */
function run(bytes: Uint8Array, size: number) {
  const repair = createTsRepair();
  const out: Uint8Array[] = [];
  for (let i = 0; i < bytes.length; i += size) out.push(repair.push(bytes.subarray(i, i + size)));
  out.push(repair.flush());
  return { out: concat(out), repairs: repair.repairs };
}

/** What came out, as "v<tag>" (video frame starts) and "a<tag>" (audio). */
function summary(bytes: Uint8Array): string[] {
  const seen: string[] = [];
  for (let i = 0; i + 188 <= bytes.length; i += 188) {
    expect(bytes[i]).toBe(0x47);
    const pid = ((bytes[i + 1] & 0x1f) << 8) | bytes[i + 2];
    const start = bytes[i + 1] & 0x40;
    const at = i + (bytes[i + 3] & 0x20 ? 5 + bytes[i + 4] : 4);
    if (pid === VIDEO && start) seen.push(`v${bytes[at + 14]}`);
    if (pid === AUDIO) seen.push(`a${bytes[at]}`);
  }
  return seen;
}

describe('replay stream repair', () => {
  const head = [pat(), pmt()];

  it('passes a clean stream through unchanged, however it is chunked', () => {
    const clean = concat([...head, ...frame(0, 1, true), audio(1), ...frame(0.04, 2), audio(2), ...frame(0.08, 3)]);
    for (const size of [1, 100, 188, 1000, clean.length]) {
      const { out, repairs } = run(clean, size);
      expect(out).toEqual(clean);
      expect(repairs).toBe(0);
    }
  });

  it('drops garbage and the frame it cut, then resumes the video at the next keyframe (audio carries on)', () => {
    const cutFrame = frame(0.04, 2)[0]; // its continuation never comes: garbage instead
    const bytes = concat([
      ...head,
      ...frame(0, 1, true),
      audio(1),
      cutFrame,
      new Uint8Array(108).fill(0xff),
      audio(2),
      ...frame(10.08, 3), // refers to pictures before the joint: dropped
      ...frame(10.12, 4, true),
      ...frame(10.16, 5),
    ]);
    for (const size of [50, 188, 4096]) {
      const { out, repairs } = run(bytes, size);
      expect(summary(out)).toEqual(['v1', 'a1', 'a2', 'v4', 'v5']);
      expect(repairs).toBe(1);
    }
  });

  it('treats a jump in the video timestamps as a joint too (a splice without garbage)', () => {
    const bytes = concat([...head, ...frame(0, 1, true), ...frame(0.04, 2), ...frame(68, 3), ...frame(68.04, 4, true), ...frame(68.08, 5)]);
    const { out, repairs } = run(bytes, 188);
    // Frame 2 was the last before the cut (may be incomplete), 3 refers to missing pictures.
    expect(summary(out)).toEqual(['v1', 'v4', 'v5']);
    expect(repairs).toBe(1);
  });

  it('closes a hole: later timestamps move back by its length, audio and video alike, in either order', () => {
    const timedAudio = (seconds: number) => packet(AUDIO, true, [...pes(seconds)]);
    const bytes = concat([
      ...head,
      ...frame(0, 1, true),
      timedAudio(0.02),
      ...frame(0.04, 2),
      timedAudio(68.01), // audio crosses the hole before the video
      ...frame(68, 3),
      ...frame(68.04, 4, true),
      timedAudio(68.05),
      ...frame(68.08, 5),
    ]);
    const holes: Hole[] = [];
    const repair = createTsRepair((h) => holes.push(h));
    const out = concat([repair.push(bytes), repair.flush()]);
    const times: string[] = [];
    for (let i = 0; i + 188 <= out.length; i += 188) {
      if (!(out[i + 1] & 0x40)) continue;
      const pid = ((out[i + 1] & 0x1f) << 8) | out[i + 2];
      const at = i + (out[i + 3] & 0x20 ? 5 + out[i + 4] : 4);
      if (pid !== VIDEO && pid !== AUDIO) continue;
      const b = out.subarray(at + 9, at + 14);
      const t = ((b[0] >> 1) & 7) * 2 ** 30 + ((b[1] << 22) | ((b[2] >> 1) << 15) | (b[3] << 7) | (b[4] >> 1));
      times.push(`${pid === VIDEO ? 'v' : 'a'}${(t / 90_000).toFixed(2)}`);
    }
    // The hole (0.04 → 68.01) is closed to a 0.1 s step; frames 2 (cut) and 3 (refers to missing pictures) still go.
    expect(times).toEqual(['v0.00', 'a0.02', 'a0.14', 'v0.17', 'a0.18', 'v0.21']);
    expect(holes).toHaveLength(1);
    expect(holes[0].at).toBeCloseTo(0.04);
    expect(holes[0].seconds).toBeCloseTo(67.87);
    // The player's position: programme time, the skipped part counted.
    expect(programmeSeconds(0.03, holes)).toBeCloseTo(0.03);
    expect(programmeSeconds(1, holes)).toBeCloseTo(68.87);
  });

  it('keeps small timestamp steps (B-frames come out of order)', () => {
    const bytes = concat([...head, ...frame(0, 1, true), ...frame(0.12, 2), ...frame(0.04, 3), ...frame(0.08, 4)]);
    expect(run(bytes, 188).repairs).toBe(0);
  });
});
