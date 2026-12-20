import { router } from 'expo-router';
import { View } from 'react-native';
import { SpatialNavigationView } from 'react-tv-space-navigation';
import { usePlaylists } from '../data/store';
import { Button } from '../ui/Button';
import { Focusable } from '../ui/Focusable';
import { useI18n } from '../ui/i18n';
import { Icon } from '../ui/Icon';
import { Row } from '../ui/Screen';
import { Text } from '../ui/Text';
import { radius } from '../ui/tokens';
import { themed, useColors } from '../ui/theme';

/** Settings → Playlists: one row per playlist (opens its edit page), then Add playlist. */
export function PlaylistSettings() {
  const colors = useColors();
  const styles = useStyles();
  const { t } = useI18n();
  const { list, activeId } = usePlaylists();
  return (
    <>
      {list.length ? (
      <SpatialNavigationView direction="vertical" style={styles.list}>
        {list.map((p) => (
          <Focusable key={p.id} accessibilityLabel={p.name} onSelect={() => router.navigate(`/playlists/${p.id}`)}>
            {({ isFocused }) => (
              <View style={[styles.row, isFocused && styles.focused]}>
                <View style={styles.rowText}>
                  <Text weight="semibold" size={16} numberOfLines={1}>{p.name}</Text>
                  <Text size={13} color={colors.textMuted} numberOfLines={1}>{t(`playlist.kind.${p.kind}`)}</Text>
                </View>
                {p.id === activeId ? (
                  <Text weight="semibold" size={12} color={colors.accentLighter} style={styles.badge}>{t('playlist.active')}</Text>
                ) : null}
                <Icon name="chevron" size={18} color={colors.textFaint} />
              </View>
            )}
          </Focusable>
        ))}
      </SpatialNavigationView>
      ) : null}
      <Row>
        <Button variant={list.length ? 'secondary' : 'primary'} icon="plus" label={t('playlist.add')} onPress={() => router.navigate('/playlists/add')} />
      </Row>
    </>
  );
}

const useStyles = themed((colors) => ({
  list: { gap: 6 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 64,
    paddingHorizontal: 16,
    borderRadius: radius.md,
    borderWidth: 2,
    borderColor: 'transparent',
    backgroundColor: colors.glass,
  },
  focused: { borderColor: colors.focusRing, backgroundColor: colors.accentSoft },
  rowText: { flex: 1, gap: 2 },
  badge: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: radius.pill, backgroundColor: colors.accentSoft, overflow: 'hidden' },
}));
