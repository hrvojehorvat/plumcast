import { useCallback, useState, type ReactNode } from 'react';
import { Platform } from 'react-native';
import { pickTrack, rememberedLanguage, startSubtitles, SUBTITLES_OFF, trackLabels, type MediaTrack } from '../core/tracks';
import { setPrefs, usePrefs } from '../data/prefs';
import { useI18n } from '../ui/i18n';
import { PickerDialog } from '../ui/PickerDialog';
import type { Action } from './parts';

const OFF = 'off';

/** Picks on this stream; undefined = not picked here, so the remembered language decides. */
type State = { stream: string; audio: MediaTrack[]; text: MediaTrack[]; audioPick?: number; textPick?: number | null };

/**
 * Audio and subtitle choice for one player (spec .ai/specs/quality-and-tracks.md). `stream` is the stream's
 * URL without the retry count, so a reconnect keeps the choice and a new channel or movie starts fresh.
 * A new stream starts in the languages picked last (prefs `audioLang`, `subtitleLang`) when it has them.
 * Pass `onTracks`, `audioTrack` and `textTrack` to <Video>, put `actions` in the button row and render `picker`.
 * Android only: the browser player reports no tracks, so no buttons show there.
 */
export function useTrackChoice(stream: string): {
  onTracks: (tracks: { audio: MediaTrack[]; text: MediaTrack[] }) => void;
  audioTrack: number | undefined;
  textTrack: number | null;
  actions: Action[];
  picker: ReactNode;
} {
  const { t } = useI18n();
  const [raw, setState] = useState<State | null>(null);
  const [open, setOpen] = useState<'audio' | 'text' | null>(null);
  const { audioLang, subtitleLang } = usePrefs();
  const state: State = raw?.stream === stream ? raw : { stream, audio: [], text: [] };
  const audioTrack = state.audioPick ?? pickTrack(state.audio, audioLang);
  const textTrack = state.textPick !== undefined ? state.textPick : startSubtitles(state.text, subtitleLang);

  const onTracks = useCallback(
    ({ audio, text }: { audio: MediaTrack[]; text: MediaTrack[] }) =>
      setState((s) => (s?.stream === stream ? { ...s, audio, text } : { stream, audio, text })),
    [stream],
  );
  const choose = (patch: Partial<State>) => {
    setState({ ...state, ...patch });
    setOpen(null);
  };
  // Remember the language for the next streams; a track without one leaves the remembered language as it was.
  const pickAudio = (index: number) => {
    choose({ audioPick: index });
    const lang = rememberedLanguage(state.audio.find((tr) => tr.index === index));
    if (lang) void setPrefs({ audioLang: lang });
  };
  const pickText = (index: number | null) => {
    choose({ textPick: index });
    const lang = index === null ? SUBTITLES_OFF : rememberedLanguage(state.text.find((tr) => tr.index === index));
    if (lang) void setPrefs({ subtitleLang: lang });
  };

  const actions: Action[] = Platform.OS === 'web' ? [] : [
    ...(state.audio.length > 1 ? [{ key: 'audio', icon: 'audio' as const, label: t('player.audio'), run: () => setOpen('audio') }] : []),
    ...(state.text.length > 0 ? [{ key: 'subtitles', icon: 'subtitles' as const, label: t('player.subtitles'), run: () => setOpen('text') }] : []),
  ];

  const names = (tracks: MediaTrack[]) => trackLabels(tracks).map((label, i) => label ?? t('player.track', { n: i + 1 }));
  let picker: ReactNode = null;
  if (open === 'audio') {
    const labels = names(state.audio);
    const current = audioTrack ?? state.audio.find((tr) => tr.selected)?.index ?? state.audio[0]?.index;
    picker = (
      <PickerDialog
        title={t('player.audio')}
        options={state.audio.map((tr, i) => ({ id: String(tr.index), label: labels[i] ?? '' }))}
        value={current === undefined ? null : String(current)}
        onPick={(id) => pickAudio(Number(id))}
        onClose={() => setOpen(null)}
      />
    );
  } else if (open === 'text') {
    const labels = names(state.text);
    picker = (
      <PickerDialog
        title={t('player.subtitles')}
        options={[{ id: OFF, label: t('player.subtitlesOff') }, ...state.text.map((tr, i) => ({ id: String(tr.index), label: labels[i] ?? '' }))]}
        value={textTrack === null ? OFF : String(textTrack)}
        onPick={(id) => pickText(id === OFF ? null : Number(id))}
        onClose={() => setOpen(null)}
      />
    );
  }

  return { onTracks, audioTrack, textTrack, actions, picker };
}
