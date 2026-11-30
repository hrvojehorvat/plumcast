import { useState } from 'react';
import { Linking, View } from 'react-native';
import { DOWNLOAD_URL, useUpdateState } from '../data/updates';
import { Focusable } from '../ui/Focusable';
import { useI18n } from '../ui/i18n';
import { Icon } from '../ui/Icon';
import { Text } from '../ui/Text';
import { themed, useColors } from '../ui/theme';
import { radius } from '../ui/tokens';

/**
 * Home's top-right note when a newer Plumcast is out (Settings → About → Check for updates). Download opens
 * the APK link; it never downloads or installs by itself. Many Android TVs have nothing to open a link with:
 * then it says where to type the link instead (the Downloader app on Fire TV).
 */
export function UpdatePill() {
  const { t } = useI18n();
  const colors = useColors();
  const styles = useStyles();
  const update = useUpdateState();
  const [noBrowser, setNoBrowser] = useState(false);
  if (update.status !== 'available' || !update.latest) return null;
  const open = () => {
    Linking.openURL(DOWNLOAD_URL).catch(() => setNoBrowser(true));
  };
  return (
    <View style={styles.pill}>
      <Icon name="down" size={14} color={colors.accentLight} />
      <Text weight="semibold" size={13}>
        {noBrowser ? t('home.updateNoBrowser') : t('home.updateAvailable', { v: update.latest })}
      </Text>
      {noBrowser ? null : (
        <Focusable accessibilityLabel={t('home.updateDownload')} onSelect={open}>
          {({ isFocused }) => (
            <View style={[styles.button, isFocused && styles.focused]}>
              <Text weight="semibold" size={13} color="#ffffff">{t('home.updateDownload')}</Text>
            </View>
          )}
        </Focusable>
      )}
    </View>
  );
}

const useStyles = themed((colors) => ({
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingLeft: 14,
    paddingRight: 6,
    paddingVertical: 5,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.glass,
  },
  button: { paddingHorizontal: 12, paddingVertical: 5, borderRadius: radius.pill, backgroundColor: colors.accent, borderWidth: 2, borderColor: 'transparent' },
  focused: { borderColor: colors.focusRing },
}));
