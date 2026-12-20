import { useState } from 'react';
import { View } from 'react-native';
import { clearList, type ChannelList } from '../data/live';
import { activePlaylist, usePlaylists } from '../data/store';
import { ClearAllDialog } from '../live/ClearAllDialog';
import { AboutSettings, GeneralSettings, LiveSettings, MovieSettings, StorageSettings } from '../settings/AppSettings';
import { GuideSettings } from '../settings/GuideSettings';
import { PlaylistSettings } from '../settings/PlaylistSettings';
import { SettingsCard } from '../settings/SettingsCard';
import { useI18n } from '../ui/i18n';
import { Screen } from '../ui/Screen';
import { themed } from '../ui/theme';

export default function Settings() {
  const styles = useStyles();
  const { t } = useI18n();
  const state = usePlaylists();
  // Clear recently watched / favorites asks first; the dialog sits outside the scrolling content.
  const [confirm, setConfirm] = useState<ChannelList | null>(null);
  const playlist = activePlaylist(state);
  const clear = () => {
    if (confirm && playlist) void clearList(confirm, playlist.id);
    setConfirm(null);
  };

  return (
    <View style={styles.page}>
      <Screen title={t('nav.settings')}>
        <SettingsCard icon="list" title={t('settings.playlists')}>
          <PlaylistSettings />
        </SettingsCard>
        <SettingsCard icon="settings" title={t('settings.general')}>
          <GeneralSettings />
        </SettingsCard>
        <SettingsCard icon="live" title={t('nav.live')}>
          <LiveSettings />
        </SettingsCard>
        <SettingsCard icon="movies" title={t('settings.moviesGroup')}>
          <MovieSettings />
        </SettingsCard>
        <SettingsCard icon="guide" title={t('settings.guide')}>
          <GuideSettings playlist={playlist} />
        </SettingsCard>
        <SettingsCard icon="storage" title={t('settings.storage')}>
          <StorageSettings onClearList={setConfirm} />
        </SettingsCard>
        <SettingsCard icon="info" title={t('settings.about')}>
          <AboutSettings />
        </SettingsCard>
      </Screen>
      {confirm ? (
        <ClearAllDialog listName={t(confirm === 'recents' ? 'live.recent' : 'live.favorites')} onCancel={() => setConfirm(null)} onClear={clear} />
      ) : null}
    </View>
  );
}

const useStyles = themed(() => ({
  page: { flex: 1 },
}));
