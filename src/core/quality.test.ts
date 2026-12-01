import { describe, expect, it } from 'vitest';
import { qualityLabel } from './quality';

describe('qualityLabel', () => {
  it('labels the common sizes', () => {
    expect(qualityLabel(3840, 2160)).toBe('4K');
    expect(qualityLabel(1920, 1080)).toBe('FHD');
    expect(qualityLabel(1280, 720)).toBe('HD');
    expect(qualityLabel(720, 576)).toBe('SD');
    expect(qualityLabel(640, 360)).toBe('SD');
  });

  it('counts cropped films by their width', () => {
    expect(qualityLabel(3840, 1600)).toBe('4K');
    expect(qualityLabel(1920, 800)).toBe('FHD');
    expect(qualityLabel(1280, 536)).toBe('HD');
  });

  it('counts narrow pictures by their height', () => {
    expect(qualityLabel(1440, 1080)).toBe('FHD');
    expect(qualityLabel(960, 720)).toBe('HD');
  });

  it('is null while the size is unknown', () => {
    expect(qualityLabel(0, 0)).toBeNull();
    expect(qualityLabel(Number.NaN, Number.NaN)).toBeNull();
  });
});
