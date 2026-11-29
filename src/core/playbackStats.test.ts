import { describe, expect, it } from 'vitest';
import { codecName, EMPTY_STATS, liveStatsLines, mbps, statsLines } from './playbackStats';

describe('playback stats', () => {
  it('names common codecs', () => {
    expect(codecName('hvc1.2.4.L153.B0')).toBe('HEVC');
    expect(codecName('avc1.640028')).toBe('H.264');
    expect(codecName('')).toBe('');
    expect(codecName('mp4v.20.9')).toBe('mp4v');
  });

  it('shows megabits, or a dash when unknown', () => {
    expect(mbps(32_400_000)).toBe('32.4 Mb/s');
    expect(mbps(0)).toBe('–');
  });

  it('builds the three lines', () => {
    expect(statsLines({ width: 3840, height: 2160, codec: 'hvc1.2.4', streamBps: 0, networkBps: 45_000_000, bufferedS: 12.34, stalls: 3 })).toEqual([
      '3840×2160 · HEVC',
      'Net 45.0 Mb/s · Stream –',
      'Buffer 12.3 s · Stalls 3',
    ]);
    expect(statsLines(EMPTY_STATS)[0]).toBe('–');
  });


  it('adds the average Auto went by for files', () => {
    expect(statsLines({ ...EMPTY_STATS, networkBps: 9_300_000 }, 'medium', 6_400_000)[1]).toBe('Net 9.3 Mb/s · Stream – · Avg 6.4 Mb/s · 1.45× ok');
    expect(statsLines({ ...EMPTY_STATS, networkBps: 9_300_000 }, 'large', 19_500_000)[1]).toBe('Net 9.3 Mb/s · Stream – · Avg 19.5 Mb/s · 0.48× too slow');
    expect(statsLines({ ...EMPTY_STATS, networkBps: 9_300_000 }, 'large', 10_000_000)[1]).toContain('0.93× tight');
    expect(statsLines({ ...EMPTY_STATS }, 'small', 6_400_000)[1]).toBe('Net – · Stream – · Avg 6.4 Mb/s');
    expect(statsLines({ ...EMPTY_STATS, networkBps: 9_300_000 })[1]).toBe('Net 9.3 Mb/s · Stream –');
  });

  it('names the buffer level of a file after the seconds', () => {
    expect(statsLines({ ...EMPTY_STATS, bufferedS: 80 }, 'large')[2]).toBe('Buffer 80.0 s (large) · Stalls 0');
  });

  it('shows no buffer for live streams (no length, so the reported value is nonsense)', () => {
    expect(statsLines({ ...EMPTY_STATS, bufferedS: 9e14 })[2]).toBe('Buffer – · Stalls 0');
    expect(statsLines({ ...EMPTY_STATS, bufferedS: -3 })[2]).toBe('Buffer – · Stalls 0');
  });
});

describe('liveStatsLines', () => {
  it('shows the reserve against the delay, stalls and drops', () => {
    const lines = liveStatsLines({ ...EMPTY_STATS, width: 1920, height: 1080, codec: 'avc1.64002a', networkBps: 9_000_000, streamBps: 5_200_000, bufferedS: 28.44, stalls: 1 }, 30, 2);
    expect(lines).toEqual(['1920×1080 · H.264', 'Net 9.0 Mb/s · Stream 5.2 Mb/s', 'Reserve 28.4 s / 30 s · Stalls 1 · Drops 2']);
  });

  it('shows a dash before anything is measured', () => {
    expect(liveStatsLines({ ...EMPTY_STATS, bufferedS: Number.NaN }, 15, 0)[2]).toBe('Reserve – / 15 s · Stalls 0 · Drops 0');
  });
});

describe('liveStatsLines account line', () => {
  it('adds the account reading from before the start, flagging another viewer', () => {
    expect(liveStatsLines(EMPTY_STATS, 30, 0, { active: 1, max: 1 })[3]).toBe('Account 1/1 before start · someone else watching');
    expect(liveStatsLines(EMPTY_STATS, 30, 0, { active: 0, max: 1 })[3]).toBe('Account 0/1 before start');
    expect(liveStatsLines(EMPTY_STATS, 30, 0, null)).toHaveLength(3);
  });
});
