import { View } from 'react-native';
import type { Playlist } from '../data/playlists';
import { useI18n } from '../ui/i18n';
import { Icon } from '../ui/Icon';
import { Text } from '../ui/Text';
import { themed, useColors } from '../ui/theme';
import { useAccountBusy } from './accountBusy';

/**
 * Home's top-right warning while another device uses all of the account's streams (src/live/accountBusy.ts,
 * read every 30 s while no video plays). Small and quiet: information, not a button.
 */
export function AccountBusyPill({ playlist }: { playlist: Playlist | null }) {
  const { t } = useI18n();
  const colors = useColors();
  const styles = useStyles();
  const busy = useAccountBusy(playlist?.kind === 'xtream' ? playlist.id : null);
  if (!busy) return null;
  return (
    <View style={styles.pill} accessibilityRole="text" accessibilityLabel={t('home.inUse')}>
      <Icon name="alert" size={14} color={colors.warning} />
      <Text weight="semibold" size={12} color={colors.warning}>{t('home.inUse')}</Text>
    </View>
  );
}

const useStyles = themed((colors) => ({
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.warningBorder,
    backgroundColor: colors.warningSoft,
  },
}));
