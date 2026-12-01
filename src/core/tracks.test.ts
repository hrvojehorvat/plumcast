import { describe, expect, it } from 'vitest';
import { languageCode, languageName, trackLabels } from './tracks';

describe('languageCode', () => {
  it('normalises two- and three-letter codes and regions', () => {
    expect(languageCode('en')).toBe('en');
    expect(languageCode('ENG')).toBe('en');
    expect(languageCode('en-US')).toBe('en');
    expect(languageCode('ger')).toBe('de');
    expect(languageCode('deu')).toBe('de');
    expect(languageCode('hrv')).toBe('hr');
    expect(languageCode('nb')).toBe('no');
  });

  it('keeps unknown codes and drops undetermined ones', () => {
    expect(languageCode('tlh')).toBe('tlh');
    expect(languageCode('und')).toBeNull();
    expect(languageCode('')).toBeNull();
    expect(languageCode(undefined)).toBeNull();
  });
});

describe('languageName', () => {
  it('names languages in their own language', () => {
    expect(languageName('de')).toBe('Deutsch');
    expect(languageName('hrv')).toBe('Hrvatski');
    expect(languageName('tlh')).toBeNull();
  });
});

describe('trackLabels', () => {
  it('prefers the title, then the language name, then the code', () => {
    expect(
      trackLabels([
        { index: 0, title: 'Director commentary', language: 'en' },
        { index: 1, language: 'deu' },
        { index: 2, language: 'tlh' },
        { index: 3 },
      ]),
    ).toEqual(['Director commentary', 'Deutsch', 'tlh', null]);
  });

  it('ignores a title that only repeats the code', () => {
    expect(trackLabels([{ index: 0, title: 'eng', language: 'eng' }])).toEqual(['English']);
  });

  it('numbers repeated names', () => {
    expect(trackLabels([{ index: 0, language: 'en' }, { index: 1, language: 'eng' }, { index: 2, language: 'de' }])).toEqual(['English', 'English 2', 'Deutsch']);
  });
});
