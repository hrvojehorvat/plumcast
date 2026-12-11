import { describe, expect, it } from 'vitest';
import { aheadSeconds, secondsAhead, shouldWait } from './replayPacing';

const ranges = (...r: [number, number][]) => ({ length: r.length, start: (i: number) => r[i][0], end: (i: number) => r[i][1] });

describe('browser replay pacing', () => {
  it('measures the buffer ahead of the playing position only', () => {
    expect(secondsAhead({ buffered: ranges([0, 90]), currentTime: 30 })).toBe(60);
    expect(secondsAhead({ buffered: ranges([0, 10], [20, 80]), currentTime: 25 })).toBe(55);
    expect(secondsAhead({ buffered: ranges([0, 10]), currentTime: 30 })).toBe(0);
    expect(secondsAhead({ buffered: ranges(), currentTime: 0 })).toBe(0);
  });

  it('keeps reading just ahead of playback, not as fast as the server sends', () => {
    const rate = 650_000; // bytes per second (a 5 Mb/s HD replay)
    // The buffer is behind what was read (mpegts.js still processing): the bytes say stop.
    expect(shouldWait(30, rate * 220, rate, 100, 60)).toBe(true);
    expect(shouldWait(30, rate * 190, rate, 100, 60)).toBe(false);
    // Enough buffered: wait, whatever the bytes say.
    expect(shouldWait(61, 0, rate, 100, 60)).toBe(true);
    // Unknown size or length: by the buffer alone.
    expect(shouldWait(30, rate * 1000, null, 100, 60)).toBe(false);
  });

  it('never starves the picture when the length guess is off', () => {
    expect(shouldWait(10, 10 ** 12, 1, 100, 60)).toBe(false);
  });
});

describe('browser replay read-ahead', () => {
  it('follows the Movie buffer level, capped by what the browser can hold', () => {
    const hd = 650_000; // 5 Mb/s
    expect(aheadSeconds(50, hd)).toBe(50);
    expect(Math.round(aheadSeconds(240, hd))).toBe(129);
    expect(Math.round(aheadSeconds(240, 2_500_000))).toBe(34); // 20 Mb/s 4K
    expect(aheadSeconds(240, null)).toBe(240);
    expect(aheadSeconds(10, hd)).toBe(30);
  });
});
