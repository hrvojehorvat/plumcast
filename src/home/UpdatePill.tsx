import { useState } from 'react';
import { View } from 'react-native';
import { pressUpdate, updateButton, useUpdateState } from '../data/updates';
import { Focusable } from '../ui/Focusable';
import { useI18n } from '../ui/i18n';
import { Icon } from '../ui/Icon';
import { Text } from '../ui/Text';
import { themed, useColors } from '../ui/theme';
import { radius } from '../ui/tokens';

/**
 * Home's top-right note when a newer Plumcast is out (Settings → About → Check for updates). The button goes
 * Download → Downloading… % → Install (src/data/updates.ts); nothing happens unless it is pressed. Where the
 * link or the installer can't be opened, it says where to type the link instead (the Downloader app on Fire TV).
 */
export function UpdatePill() {
  const { t } = useI18n();
  const colors = useColors();
  const styles = useStyles();
  const update = useUpdateState();
  const [noBrowser, setNoBrowser] = useState(false);
  if (update.status !== 'available' || !update.latest) return null;
  const button = updateButton(update.download);
  const label = t(button.key, button.values);
  const open = () => {
    void pressUpdate().then((ok) => setNoBrowser(!ok));
  };
  return (
    <View style={styles.pill}>
      <Icon name="download" size={14} color={colors.accentLight} />
      <Text weight="semibold" size={13}>
        {noBrowser
          ? t('home.updateNoBrowser')
          : update.download.status === 'failed'
            ? t('home.updateDownloadFailed')
            : t('home.updateAvailable', { v: update.latest })}
      </Text>
      {noBrowser ? null : (
        <Focusable accessibilityLabel={label} onSelect={open}>
          {({ isFocused }) => (
            <View style={[styles.button, button.busy && styles.busy, isFocused && styles.focused]}>
              <Icon name={button.icon} size={14} color={button.busy ? colors.textMuted : '#ffffff'} />
              <Text weight="semibold" size={13} color={button.busy ? colors.textMuted : '#ffffff'}>{label}</Text>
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
  button: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: radius.pill,
    backgroundColor: colors.accent,
    borderWidth: 2,
    borderColor: 'transparent',
  },
  // Downloading: grey, presses ignored, but still focusable (the D-pad focus doesn't jump away).
  busy: { backgroundColor: colors.glassStrong },
  focused: { borderColor: colors.focusRing },
}));
