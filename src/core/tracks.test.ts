import { describe, expect, it } from 'vitest';
import { languageCode, languageName, pickTrack, rememberedLanguage, startSubtitles, SUBTITLES_OFF, trackLabels } from './tracks';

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

describe('remembered languages', () => {
  const tracks = [{ index: 3, language: 'eng' }, { index: 5, language: 'ger' }, { index: 7 }];

  it('remembers a picked track by its language code', () => {
    expect(rememberedLanguage({ index: 5, language: 'ger' })).toBe('de');
    expect(rememberedLanguage({ index: 7 })).toBeNull();
    expect(rememberedLanguage(undefined)).toBeNull();
  });

  it('finds the language in any spelling', () => {
    expect(pickTrack(tracks, 'de')).toBe(5);
    expect(pickTrack(tracks, 'deu')).toBe(5);
    expect(pickTrack(tracks, 'en')).toBe(3);
  });

  it('leaves the default when the stream lacks the language or none is remembered', () => {
    expect(pickTrack(tracks, 'hr')).toBeUndefined();
    expect(pickTrack(tracks, null)).toBeUndefined();
  });

  it('starts subtitles only in the remembered language', () => {
    expect(startSubtitles(tracks, 'de')).toBe(5);
    expect(startSubtitles(tracks, 'hr')).toBeNull();
    expect(startSubtitles(tracks, SUBTITLES_OFF)).toBeNull();
    expect(startSubtitles(tracks, null)).toBeNull();
  });
});
