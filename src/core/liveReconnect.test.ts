import { describe, expect, it } from 'vitest';
import { createLiveReconnect, FIRST_RETRY_MS, isStuck, RECONNECT_DELAYS_MS, STUCK_MS } from './liveReconnect';

describe('live reconnect', () => {
  it('retries once quietly before the first picture, then gives up', () => {
    const r = createLiveReconnect();
    expect(r.drop()).toBe(FIRST_RETRY_MS);
    expect(r.drop()).toBeNull();
  });

  it('never gives up once the picture was on, waiting longer after each failed try', () => {
    const r = createLiveReconnect();
    r.pictureUp();
    const delays = Array.from({ length: 8 }, () => r.drop());
    expect(delays).toEqual([300, 1000, 2000, 5000, 5000, 5000, 5000, 5000]);
  });

  it('reconnects at once again after the picture came back', () => {
    const r = createLiveReconnect();
    r.pictureUp();
    r.drop();
    r.drop();
    r.pictureUp();
    expect(r.drop()).toBe(RECONNECT_DELAYS_MS[0]);
  });

  it('keeps reconnecting through many takeovers (another device on the same account)', () => {
    const r = createLiveReconnect();
    for (let i = 0; i < 100; i++) {
      r.pictureUp();
      expect(r.drop()).toBe(RECONNECT_DELAYS_MS[0]);
    }
  });

  it('starts over after Try again', () => {
    const r = createLiveReconnect();
    r.drop();
    expect(r.drop()).toBeNull();
    r.reset();
    expect(r.drop()).toBe(FIRST_RETRY_MS);
  });

  it('calls a picture stuck after 10 s without progress', () => {
    expect(isStuck(STUCK_MS - 1, 0, true)).toBe(false);
    expect(isStuck(STUCK_MS, 0, true)).toBe(true);
    // A longer limit (replays in Apple's player).
    expect(isStuck(STUCK_MS, 0, true, 30_000)).toBe(false);
    expect(isStuck(30_000, 0, true, 30_000)).toBe(true);
  });

  it('never calls a stream stuck whose position was never seen moving (no progress reports)', () => {
    expect(isStuck(10 * STUCK_MS, 0, false)).toBe(false);
  });
});
