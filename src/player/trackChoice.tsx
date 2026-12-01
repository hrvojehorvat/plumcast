import { useCallback, useState, type ReactNode } from 'react';
import { Platform } from 'react-native';
import { trackLabels, type MediaTrack } from '../core/tracks';
import { useI18n } from '../ui/i18n';
import { PickerDialog } from '../ui/PickerDialog';
import type { Action } from './parts';

const OFF = 'off';

type State = { stream: string; audio: MediaTrack[]; text: MediaTrack[]; audioPick?: number; textPick: number | null };

/**
 * Audio and subtitle choice for one player (spec .ai/specs/quality-and-tracks.md). `stream` is the stream's
 * URL without the retry count, so a reconnect keeps the choice and a new channel or movie starts fresh.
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
  const state: State = raw?.stream === stream ? raw : { stream, audio: [], text: [], textPick: null };

  const onTracks = useCallback(
    ({ audio, text }: { audio: MediaTrack[]; text: MediaTrack[] }) =>
      setState((s) => (s?.stream === stream ? { ...s, audio, text } : { stream, audio, text, textPick: null })),
    [stream],
  );
  const choose = (patch: Partial<State>) => {
    setState({ ...state, ...patch });
    setOpen(null);
  };

  const actions: Action[] = Platform.OS === 'web' ? [] : [
    ...(state.audio.length > 1 ? [{ key: 'audio', icon: 'audio' as const, label: t('player.audio'), run: () => setOpen('audio') }] : []),
    ...(state.text.length > 0 ? [{ key: 'subtitles', icon: 'subtitles' as const, label: t('player.subtitles'), run: () => setOpen('text') }] : []),
  ];

  const names = (tracks: MediaTrack[]) => trackLabels(tracks).map((label, i) => label ?? t('player.track', { n: i + 1 }));
  let picker: ReactNode = null;
  if (open === 'audio') {
    const labels = names(state.audio);
    const current = state.audioPick ?? state.audio.find((tr) => tr.selected)?.index ?? state.audio[0]?.index;
    picker = (
      <PickerDialog
        title={t('player.audio')}
        options={state.audio.map((tr, i) => ({ id: String(tr.index), label: labels[i] ?? '' }))}
        value={current === undefined ? null : String(current)}
        onPick={(id) => choose({ audioPick: Number(id) })}
        onClose={() => setOpen(null)}
      />
    );
  } else if (open === 'text') {
    const labels = names(state.text);
    picker = (
      <PickerDialog
        title={t('player.subtitles')}
        options={[{ id: OFF, label: t('player.subtitlesOff') }, ...state.text.map((tr, i) => ({ id: String(tr.index), label: labels[i] ?? '' }))]}
        value={state.textPick === null ? OFF : String(state.textPick)}
        onPick={(id) => choose({ textPick: id === OFF ? null : Number(id) })}
        onClose={() => setOpen(null)}
      />
    );
  }

  return { onTracks, audioTrack: state.audioPick, textTrack: state.textPick, actions, picker };
}
