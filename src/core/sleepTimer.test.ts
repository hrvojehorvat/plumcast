import { describe, expect, it } from 'vitest';
import { cleanCustom, extendTimer, formatCountdown, parseMinutes, sleepPhase, startTimer, stepMinutes, typeDigit, WARNING_MS, type SleepTimer } from './sleepTimer';

const MIN = 60_000;
const NOW = 1_700_000_000_000;

describe('sleep timer', () => {
  it('reads typed minutes 1–600 only', () => {
    expect(parseMinutes('45')).toBe(45);
    expect(parseMinutes(' 1 ')).toBe(1);
    expect(parseMinutes('600')).toBe(600);
    expect(['', '0', '601', '-5', '4.5', '1e2', 'abc', '99999'].map(parseMinutes)).toEqual(Array(8).fill(null));
  });

  it('keeps a stored custom value only when it is in range', () => {
    expect(cleanCustom(90)).toBe(90);
    expect([undefined, 0, 601, '30', NaN].map(cleanCustom)).toEqual(Array(5).fill(45));
  });

  it('starts a minutes timer from now', () => {
    expect(startTimer({ kind: 'minutes', minutes: 15 }, NOW)?.endsAt).toBe(NOW + 15 * MIN);
    expect(startTimer({ kind: 'minutes', minutes: 0 }, NOW)).toBeNull();
  });

  it('runs "end of programme" to the end of what is on now, and needs one', () => {
    expect(startTimer({ kind: 'programme' }, NOW, NOW + 20 * MIN)?.endsAt).toBe(NOW + 20 * MIN);
    expect(startTimer({ kind: 'programme' }, NOW, null)).toBeNull();
    expect(startTimer({ kind: 'programme' }, NOW, NOW)).toBeNull();
  });

  it('extends by the same period from the moment of the key press, never forever', () => {
    const timer = startTimer({ kind: 'minutes', minutes: 45 }, NOW) as SleepTimer;
    const pressedAt = timer.endsAt - 30_000;
    expect(extendTimer(timer, pressedAt).endsAt).toBe(pressedAt + 45 * MIN);
  });

  it('extends "end of programme" to the next programme end, or 30 min without a guide', () => {
    const timer = startTimer({ kind: 'programme' }, NOW, NOW + 10 * MIN) as SleepTimer;
    const pressedAt = NOW + 9.5 * MIN;
    expect(extendTimer(timer, pressedAt, NOW + 70 * MIN).endsAt).toBe(NOW + 70 * MIN);
    expect(extendTimer(timer, pressedAt, null).endsAt).toBe(pressedAt + 30 * MIN);
    expect(extendTimer(timer, pressedAt, NOW).endsAt).toBe(pressedAt + 30 * MIN);
  });

  it('warns in the last minute and ends at the deadline', () => {
    const timer = startTimer({ kind: 'minutes', minutes: 15 }, NOW) as SleepTimer;
    expect(sleepPhase(timer, NOW)).toBe('running');
    expect(sleepPhase(timer, timer.endsAt - WARNING_MS - 1)).toBe('running');
    expect(sleepPhase(timer, timer.endsAt - WARNING_MS)).toBe('warning');
    expect(sleepPhase(timer, timer.endsAt - 1)).toBe('warning');
    expect(sleepPhase(timer, timer.endsAt)).toBe('done');
  });

  it('formats the countdown, rounding up to whole seconds', () => {
    expect(formatCountdown(59_001)).toBe('1:00');
    expect(formatCountdown(59_000)).toBe('0:59');
    expect(formatCountdown(500)).toBe('0:01');
    expect(formatCountdown(-5)).toBe('0:00');
    expect(formatCountdown(12 * MIN + 5_000)).toBe('12:05');
    expect(formatCountdown(60 * MIN)).toBe('1:00:00');
  });

  it('steps custom minutes by 5 on the grid, by 1 below 5, within 1–600', () => {
    expect(stepMinutes(45, 'up')).toBe(50);
    expect(stepMinutes(47, 'up')).toBe(50);
    expect(stepMinutes(47, 'down')).toBe(45);
    expect(stepMinutes(5, 'down')).toBe(4);
    expect(stepMinutes(3, 'up')).toBe(4);
    expect(stepMinutes(4, 'up')).toBe(5);
    expect(stepMinutes(1, 'down')).toBe(1);
    expect(stepMinutes(600, 'up')).toBe(600);
  });

  it('types custom minutes digit by digit: first replaces, then appends, max 3 digits, within 1–600', () => {
    expect(typeDigit(45, true, '9')).toBe(9);
    expect(typeDigit(9, false, '0')).toBe(90);
    expect(typeDigit(90, false, '5')).toBe(600);
    expect(typeDigit(12, false, '0')).toBe(120);
    expect(typeDigit(120, false, '5')).toBe(205);
    expect(typeDigit(45, true, '0')).toBe(1);
  });
});
