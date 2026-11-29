import { describe, expect, it } from 'vitest';
import { canRead, IGNORE_AFTER_OWN_MS, isBusy, READING_FRESH_MS } from './accountBusy';

describe('account busy', () => {
  const reading = (active: number, max: number, at = 0) => ({ playlistId: 1, active, max, at });

  it('is busy when every stream the account may open is open', () => {
    expect(isBusy(reading(1, 1), 1, 1_000)).toBe(true);
    expect(isBusy(reading(2, 2), 1, 1_000)).toBe(true);
  });

  it('is not busy with a free stream, no limit, or no reading', () => {
    expect(isBusy(reading(0, 1), 1, 1_000)).toBe(false);
    expect(isBusy(reading(1, 2), 1, 1_000)).toBe(false);
    expect(isBusy(reading(3, 0), 1, 1_000)).toBe(false);
    expect(isBusy(null, 1, 1_000)).toBe(false);
  });

  it('ignores another playlist and an old reading', () => {
    expect(isBusy(reading(1, 1), 2, 1_000)).toBe(false);
    expect(isBusy(reading(1, 1), 1, READING_FRESH_MS + 1)).toBe(false);
  });

  it('reads only while none of our videos plays, and not right after ours ended', () => {
    expect(canRead(100_000, 1, null)).toBe(false);
    expect(canRead(100_000, 0, null)).toBe(true);
    expect(canRead(100_000, 0, 100_000 - IGNORE_AFTER_OWN_MS + 1)).toBe(false);
    expect(canRead(100_000, 0, 100_000 - IGNORE_AFTER_OWN_MS)).toBe(true);
  });
});
