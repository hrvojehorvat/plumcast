import Constants from 'expo-constants';
import { useState } from 'react';
import { Platform, View } from 'react-native';
import { BUFFER_CHOICES, type BufferChoice } from '../core/buffer';
import type { Lang } from '../core/i18n';
import { LIVE_DELAYS, liveDelayMs, prefsForDelay, prefsForFormat, type LiveDelay } from '../core/liveDelay';
import { allowedFormat, type StreamFormat } from '../core/streams';
import { clearGuideCache } from '../data/guide';
import { countFavoritesAndRecents, useLiveVersion, type ChannelList } from '../data/live';
import { setPrefs, usePrefs } from '../data/prefs';
import { checkForUpdates, hasUpdate, pressUpdate, updateButton, useUpdateState } from '../data/updates';
import { activePlaylist, usePlaylists } from '../data/store';
import { screenOff, useScreenOffAllowed } from '../player/screenOff';
import { lastBufferLevel } from '../player/useBufferLevel';
import { Button } from '../ui/Button';
import { useI18n } from '../ui/i18n';
import { Row } from '../ui/Screen';
import { Segmented } from '../ui/Segmented';
import { Text } from '../ui/Text';
import { themed, useColors } from '../ui/theme';
import { useQuery } from '../ui/useQuery';

/** Language names in their own language, so anyone can find theirs. */
const LANG_NAMES: Record<Lang, string> = { en: 'English', de: 'Deutsch', hr: 'Hrvatski' };

/** Settings → General: Language, Appearance (Dark default, Light, Same as device; src/ui/theme.ts), Clock, and (Android) the sleep timer turning the TV off. */
export function GeneralSettings() {
  const styles = useStyles();
  const { t } = useI18n();
  const { lang, appearance, clock24 } = usePrefs();
  return (
    <View style={styles.section}>
      <View style={styles.item}>
        <Text weight="semibold" size={16}>{t('settings.language')}</Text>
        <Segmented<'device' | Lang>
          options={[{ value: 'device', label: t('settings.langDevice') }, ...(Object.keys(LANG_NAMES) as Lang[]).map((l) => ({ value: l, label: LANG_NAMES[l] }))]}
          value={lang ?? 'device'}
          onChange={(v) => void setPrefs({ lang: v === 'device' ? null : v })}
        />
      </View>
      <View style={styles.item}>
        <Text weight="semibold" size={16}>{t('settings.appearance')}</Text>
        <Segmented<'dark' | 'light' | 'device'>
          options={[
            { value: 'dark', label: t('settings.appearanceDark') },
            { value: 'light', label: t('settings.appearanceLight') },
            { value: 'device', label: t('settings.langDevice') },
          ]}
          value={appearance}
          onChange={(v) => void setPrefs({ appearance: v })}
        />
      </View>
      <View style={styles.item}>
        <Text weight="semibold" size={16}>{t('settings.clock')}</Text>
        <Segmented<'24' | '12'>
          options={[
            { value: '24', label: t('settings.clock24') },
            { value: '12', label: t('settings.clock12') },
          ]}
          value={clock24 ? '24' : '12'}
          onChange={(v) => void setPrefs({ clock24: v === '24' })}
        />
      </View>
      <SleepTurnOff />
    </View>
  );
}

/** Settings → Live TV: how Xtream live channels are requested, the live delay and its stats. */
export function LiveSettings() {
  const colors = useColors();
  const styles = useStyles();
  const { t } = useI18n();
  const { streamFormat, liveDelay, liveStats } = usePrefs();
  // The delay needs HLS; an Xtream account that offers only MPEG-TS plays live without it.
  const playlist = activePlaylist(usePlaylists());
  const hlsOffered = allowedFormat('m3u8', playlist?.account?.allowedFormats) === 'm3u8';
  return (
    <View style={styles.section}>
      <View style={styles.item}>
        <Text weight="semibold" size={16}>{t('settings.format')}</Text>
        <Text size={13} color={colors.textMuted} style={styles.hint}>{t('settings.formatHint')}</Text>
        <Segmented<StreamFormat>
          options={[
            { value: 'ts', label: 'MPEG-TS' },
            { value: 'm3u8', label: 'HLS' },
          ]}
          value={streamFormat}
          onChange={(v) => void setPrefs(prefsForFormat(v, liveDelay))}
        />
      </View>
      <View style={styles.item}>
        <Text weight="semibold" size={16}>{t('settings.liveDelay')}</Text>
        <Text size={13} color={colors.textMuted} style={styles.hint}>{t('settings.liveDelayHint')}</Text>
        <Segmented<LiveDelay>
          options={LIVE_DELAYS.map((d) => ({ value: d, label: t(d === 'off' ? 'settings.liveDelay.off' : `settings.buffer.${d}`) }))}
          value={liveDelay}
          onChange={(v) => void setPrefs(prefsForDelay(v))}
        />
        {liveDelay !== 'off' ? (
          <Text size={13} color={colors.textMuted}>
            {hlsOffered ? t('settings.liveDelayNow', { seconds: liveDelayMs(liveDelay) / 1000 }) : t('settings.liveDelayNoHls')}
          </Text>
        ) : null}
        {/* Live stats belong to the live delay: nested under it, usable only while a delay is on. */}
        <View style={styles.nested}>
          <Text weight="semibold" size={15} color={liveDelay === 'off' ? colors.textMuted : colors.text}>{t('settings.liveStats')}</Text>
          <Text size={13} color={colors.textMuted} style={styles.hint}>
            {liveDelay === 'off' ? t('settings.liveStatsNeedsDelay') : t('settings.liveStatsHint')}
          </Text>
          <Segmented<'off' | 'on'>
            options={[
              { value: 'off', label: t('settings.statsOff') },
              { value: 'on', label: t('settings.statsOn') },
            ]}
            value={liveStats && liveDelay !== 'off' ? 'on' : 'off'}
            onChange={(v) => void setPrefs({ liveStats: v === 'on' })}
            disabled={liveDelay === 'off'}
          />
        </View>
      </View>
    </View>
  );
}

/** Settings → Movies, series and replays: how far ahead they load, and their stats. */
export function MovieSettings() {
  const colors = useColors();
  const styles = useStyles();
  const { t } = useI18n();
  const { playbackStats, movieBuffer } = usePrefs();
  return (
    <View style={styles.section}>
      <View style={styles.item}>
        <Text weight="semibold" size={16}>{t('settings.buffer')}</Text>
        <Text size={13} color={colors.textMuted} style={styles.hint}>{t('settings.bufferHint')}</Text>
        <Segmented<BufferChoice>
          options={BUFFER_CHOICES.map((choice) => ({ value: choice, label: t(`settings.buffer.${choice}`) }))}
          value={movieBuffer}
          onChange={(v) => void setPrefs({ movieBuffer: v })}
        />
        {movieBuffer === 'auto' && lastBufferLevel() ? (
          <Text size={13} color={colors.textMuted}>{t('settings.bufferLast', { level: t(`settings.buffer.${lastBufferLevel()!}`) })}</Text>
        ) : null}
        {/* Movie stats belong to the movie buffer: nested under it. */}
        <View style={styles.nested}>
          <Text weight="semibold" size={15}>{t('settings.stats')}</Text>
          <Text size={13} color={colors.textMuted} style={styles.hint}>{t('settings.statsHint')}</Text>
          <Segmented<'off' | 'on'>
            options={[
              { value: 'off', label: t('settings.statsOff') },
              { value: 'on', label: t('settings.statsOn') },
            ]}
            value={playbackStats ? 'on' : 'off'}
            onChange={(v) => void setPrefs({ playbackStats: v === 'on' })}
          />
        </View>
      </View>
    </View>
  );
}

/**
 * Settings → General → Sleep timer turns the TV off (src/player/screenOff.ts): On opens Android's permission
 * screen, Off gives the permission back. Not on web; on a device without that screen, only a note.
 */
function SleepTurnOff() {
  const colors = useColors();
  const styles = useStyles();
  const { t } = useI18n();
  const { allowed, refreshSoon } = useScreenOffAllowed();
  const [canAsk] = useState(screenOff.canAsk);
  if (Platform.OS === 'web') return null;
  return (
    <View style={styles.item}>
      <Text weight="semibold" size={16}>{t('settings.sleepOff')}</Text>
      <Text size={13} color={colors.textMuted} style={styles.hint}>{t(canAsk || allowed ? 'settings.sleepOffHint' : 'settings.sleepOffUnavailable')}</Text>
      {canAsk || allowed ? (
        <Segmented<'off' | 'on'>
          options={[
            { value: 'off', label: t('settings.statsOff') },
            { value: 'on', label: t('settings.statsOn') },
          ]}
          value={allowed ? 'on' : 'off'}
          onChange={(v) => {
            void setPrefs({ sleepAdminAsked: true });
            if (v === 'on') screenOff.askToAllow();
            else {
              screenOff.revoke();
              refreshSoon();
            }
          }}
        />
      ) : null}
    </View>
  );
}

/**
 * Settings → About → Check for updates (src/data/updates.ts): a switch, what the last check found, Check now,
 * and Download → Downloading… % → Install when a newer release is out (same button as the Home pill).
 */
function UpdateSettings() {
  const colors = useColors();
  const styles = useStyles();
  const { t } = useI18n();
  const { updateCheck } = usePrefs();
  const update = useUpdateState();
  const [noBrowser, setNoBrowser] = useState(false);
  const available = hasUpdate(update);
  const button = updateButton(update.download);
  const status =
    update.status === 'checking'
      ? t('settings.updateChecking')
      : update.status === 'available' && update.latest
        ? t('settings.updateAvailable', { v: update.latest })
        : update.status === 'current'
          ? t('settings.updateCurrent')
          : update.status === 'failed'
            ? t('settings.updateFailed')
            : null;
  return (
    <View style={[styles.item, styles.subsection]}>
      <Text weight="semibold" size={16}>{t('settings.updates')}</Text>
      <Text size={13} color={colors.textMuted} style={styles.hint}>{t('settings.updatesHint')}</Text>
      <Segmented<'off' | 'on'>
        options={[
          { value: 'off', label: t('settings.statsOff') },
          { value: 'on', label: t('settings.statsOn') },
        ]}
        value={updateCheck ? 'on' : 'off'}
        onChange={(v) => void setPrefs({ updateCheck: v === 'on' })}
      />
      {status ? <Text size={13} color={update.status === 'available' ? colors.accentLight : colors.textMuted}>{status}</Text> : null}
      {available && update.download.status === 'failed' ? <Text size={13} color={colors.textMuted}>{t('home.updateDownloadFailed')}</Text> : null}
      {available && noBrowser ? <Text size={13} color={colors.textMuted}>{t('home.updateNoBrowser')}</Text> : null}
      <Row style={styles.center}>
        {available ? (
          <Button
            variant={button.busy ? 'secondary' : 'primary'}
            icon={button.icon}
            label={t(button.key, button.values)}
            busy={button.busy}
            onPress={() => void pressUpdate().then((ok) => setNoBrowser(!ok))}
          />
        ) : null}
        <Button icon="refresh" label={t('settings.checkNow')} busy={update.status === 'checking'} onPress={() => void checkForUpdates({ force: true })} />
      </Row>
    </View>
  );
}

/**
 * Clear recently watched / favorites (Live TV, active playlist). The confirm dialog is drawn by the
 * screen (outside the scrolling content), so this only asks for it.
 */
function ChannelListSettings({ onClear }: { onClear: (list: ChannelList) => void }) {
  const colors = useColors();
  const styles = useStyles();
  const { t } = useI18n();
  const playlist = activePlaylist(usePlaylists());
  const version = useLiveVersion();
  const counts = useQuery(playlist ? String(playlist.id) : null, () => countFavoritesAndRecents(playlist!.id), version);
  if (!playlist) return null;
  return (
    <View style={styles.subsection}>
      <Text size={13} color={colors.textMuted} style={styles.hint}>{t('settings.listsHint', { playlist: playlist.name })}</Text>
      <Row style={styles.center}>
        <Button icon="trash" label={t('settings.clearRecent')} disabled={!counts?.recent} onPress={() => onClear('recents')} />
        <Button icon="trash" label={t('settings.clearFavorites')} disabled={!counts?.favorites} onPress={() => onClear('favorites')} />
      </Row>
    </View>
  );
}

/** Settings → Storage: clear the guide cache, recently watched and favorites. */
export function StorageSettings({ onClearList }: { onClearList: (list: ChannelList) => void }) {
  const colors = useColors();
  const styles = useStyles();
  const { t } = useI18n();
  const [state, setState] = useState<'idle' | 'busy' | 'done'>('idle');
  const clear = async () => {
    setState('busy');
    try {
      await clearGuideCache();
      setState('done');
    } catch (error) {
      console.warn('Plumcast cache could not be cleared', error);
      setState('idle');
    }
  };
  return (
    <View style={[styles.section, styles.tight]}>
      <Text weight="semibold" size={16}>{t('settings.clearCache')}</Text>
      <Text size={13} color={colors.textMuted} style={styles.hint}>{t('settings.clearHint')}</Text>
      <Row style={styles.center}>
        <Button icon="trash" label={t('settings.clearCache')} busy={state === 'busy'} onPress={() => void clear()} />
        {state === 'done' ? <Text size={14} color={colors.textSoft}>{t('settings.cleared')}</Text> : null}
      </Row>
      <ChannelListSettings onClear={onClearList} />
    </View>
  );
}

/** Settings → About: version, what Plumcast is, Check for updates. */
export function AboutSettings() {
  const colors = useColors();
  const styles = useStyles();
  const { t } = useI18n();
  const version = Constants.expoConfig?.version ?? '';
  return (
    <View style={[styles.section, styles.tight]}>
      <Text weight="semibold" size={16}>{`Plumcast${version ? ` · ${t('settings.version', { v: version })}` : ''}`}</Text>
      <Text size={13} color={colors.textMuted} style={styles.hint}>{t('settings.aboutText')}</Text>
      <UpdateSettings />
    </View>
  );
}

const useStyles = themed((colors) => ({
  section: { gap: 20 },
  label: { letterSpacing: 1 },
  item: { gap: 8 },
  hint: { lineHeight: 18 },
  // A setting that belongs to the one above: indented, joined to it by a thin accent line.
  nested: { gap: 8, marginTop: 6, marginLeft: 8, paddingLeft: 20, borderLeftWidth: 2, borderLeftColor: colors.accentSoft },
  center: { alignItems: 'center' },
  subsection: { marginTop: 8 },
  tight: { gap: 10 },
}));
