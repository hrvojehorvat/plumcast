import { describe, expect, it } from 'vitest';
import { darkColors, lightColors, paletteFor } from './tokens';

describe('appearance', () => {
  it('is dark or light as chosen, whatever the device says', () => {
    expect(paletteFor('dark', 'light')).toBe(darkColors);
    expect(paletteFor('light', 'dark')).toBe(lightColors);
  });

  it('follows the device with "Same as device", dark when the device says nothing', () => {
    expect(paletteFor('device', 'light')).toBe(lightColors);
    expect(paletteFor('device', 'dark')).toBe(darkColors);
    expect(paletteFor('device', null)).toBe(darkColors);
  });

  it('has every dark colour in light too, and keeps dark as it was', () => {
    expect(Object.keys(lightColors).sort()).toEqual(Object.keys(darkColors).sort());
    expect(darkColors.bg).toBe('#0c0a12');
    expect(darkColors.accent).toBe('#a45cdb');
  });
});
