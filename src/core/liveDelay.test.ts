import { describe, expect, it } from 'vitest';
import { isLiveDelay, liveBuffer, liveDelayMs, normalizeLive, prefsForDelay, prefsForFormat } from './liveDelay';

describe('live delay', () => {
  it('maps the levels to seconds behind live, Maximum below the 60 s window', () => {
    expect([liveDelayMs('off'), liveDelayMs('small'), liveDelayMs('medium'), liveDelayMs('large'), liveDelayMs('max')]).toEqual([0, 15_000, 30_000, 45_000, 55_000]);
  });

  it('switches live to HLS when a delay is chosen, and back to MPEG-TS when Off', () => {
    expect(prefsForDelay('medium')).toEqual({ liveDelay: 'medium', streamFormat: 'm3u8' });
    expect(prefsForDelay('off')).toEqual({ liveDelay: 'off', streamFormat: 'ts' });
  });

  it('turns the delay off when MPEG-TS is chosen, keeps it with HLS', () => {
    expect(prefsForFormat('ts', 'large')).toEqual({ streamFormat: 'ts', liveDelay: 'off' });
    expect(prefsForFormat('m3u8', 'large')).toEqual({ streamFormat: 'm3u8', liveDelay: 'large' });
  });

  it('has no live buffer when Off', () => {
    expect(liveBuffer('off')).toBeNull();
  });

  it('plays at the delay, drifts around it, and loads a little past it', () => {
    expect(liveBuffer('small')).toEqual({ targetOffsetMs: 15_000, minOffsetMs: 5_000, maxOffsetMs: 35_000, aheadMs: 30_000, loadRetries: 30 });
    expect(liveBuffer('max')?.minOffsetMs).toBe(45_000);
  });

  it('accepts only known levels', () => {
    expect(isLiveDelay('medium')).toBe(true);
    expect(isLiveDelay('huge')).toBe(false);
  });

  it('makes stored settings consistent: unknown delay → Off, any delay → HLS', () => {
    expect(normalizeLive('ts', 'medium')).toEqual({ liveDelay: 'medium', streamFormat: 'm3u8' });
    expect(normalizeLive('m3u8', 'off')).toEqual({ liveDelay: 'off', streamFormat: 'm3u8' });
    expect(normalizeLive('ts', 'huge')).toEqual({ liveDelay: 'off', streamFormat: 'ts' });
    expect(normalizeLive(undefined, undefined)).toEqual({ liveDelay: 'off', streamFormat: 'ts' });
  });
});
