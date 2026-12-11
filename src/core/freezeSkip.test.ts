import { describe, expect, it } from 'vitest';
import { freezeJump, MAX_JUMPS, STEP_S, type FreezeState, type MediaNow } from './freezeSkip';

const held: FreezeState = { sawPicture: true, pictureAt: 0, timeAtPicture: 81, jumps: 0 };
const media = (over: Partial<MediaNow> = {}): MediaNow => ({ now: 1000, currentTime: 82, duration: 3900, playing: true, readyState: 4, ...over });

describe('jumping over holes in Apple\'s player', () => {
  it('jumps ahead when the picture holds while the time runs', () => {
    expect(freezeJump(held, media())).toBe(82 + STEP_S);
  });

  it('waits while the hold is still short', () => {
    expect(freezeJump(held, media({ now: 500 }))).toBeNull();
  });

  it('leaves a still picture alone when the time stands too (loading, not a hole)', () => {
    expect(freezeJump(held, media({ currentTime: 81.2 }))).toBeNull();
    expect(freezeJump(held, media({ readyState: 2 }))).toBeNull();
  });

  it('does nothing paused, or before any picture in this mode (full screen without callbacks)', () => {
    expect(freezeJump(held, media({ playing: false }))).toBeNull();
    expect(freezeJump({ ...held, sawPicture: false }, media())).toBeNull();
  });

  it('gives up after the most jumps and never jumps into the end', () => {
    expect(freezeJump({ ...held, jumps: MAX_JUMPS }, media())).toBeNull();
    expect(freezeJump(held, media({ duration: 85 }))).toBeNull();
  });
});
